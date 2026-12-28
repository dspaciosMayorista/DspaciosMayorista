# Universal name policy — uppercase on save (PR #462): owner guide and coverage matrix

Status: implemented in PR #462 (unmerged, nothing deployed). Migrations 379 (new records) and 381 (historical conversion, owner-authorised December 2026) were tested locally on disposable PostgreSQL (preflight/apply/postcheck/repeat/rollback/re-apply); neither has been applied to the shared TEST or production databases. Owner order (ascending file order 379 → 380 → 381): `preflight_380` → migration 380 (guard) → `postcheck_380` → `preflight_381` → migration 381 (conversion) → `postcheck_381` → Preview verification; production waits for TEST approval (`pr462-381-recorrido-test.md`).

## 1. The rule (owner decision, supersedes every earlier exclusion)

Every personal, business and entity **name** is stored in uppercase (`toLocaleUpperCase("es-CO")`, so `ñ`, accents and `'` survive):
clients, passengers, prospects/leads and CRM contacts of every category, B2B allies (agencies, freelancers, companies — including
legal/business names and the fiscal-name snapshots on contracts), suppliers, and internal staff (profiles, advisor catalogue, advisor/signature snapshots).

**Left as typed (owner answers):** product-catalogue names — hotels, destinations, airlines, programmes, packages, services, room categories.

**Never uppercased:** e-mail, phone, document/NIT numbers, URLs, free-text messages/notes/descriptions, credentials, technical keys, bank names, addresses.
`contacto` fields hold either a person or a phone/e-mail: a value containing `@`, a URL or 7+ digits is left unchanged (`contactoEnMayusculas`).

## 2. Historical-data boundary

* **Application code and migration 379** apply to new records and explicitly saved edits only: 379 uses `BEFORE INSERT` triggers (never `UPDATE`), an edit form that re-sends an unchanged name does not rewrite history (`nombreSiCambia(actual, nuevo)`), and rendering never uppercases (a legacy mixed-case row is shown as stored).
* **Historical conversion is now authorised by the owner and lives in migration 381 (§6)** — the only place existing rows are rewritten, with a restricted backup, a rollback and a postcheck. Until 381 is applied, existing rows keep their typing.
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
5. (See also §6.3 for the historical-conversion exceptions.) **Frozen acceptance snapshots** compared by hash (`aceptar_cuenta_cobro`) and the **#63 frozen offer snapshot** (hotel supplier inside the snapshot/fingerprint) — intentionally unchanged to keep their hashes stable; only the table rows built from them are uppercase.
6. Pending `b2b_solicitudes` approved as "existing ficha" write no name; legacy rows keep their typing.
7. `auth.users.raw_user_meta_data` of accounts that already exist (new accounts and explicit profile saves are uppercase).
8. `liquidacion_comisiones`/`rentabilidad` advisor columns are derived (grouping is already case-insensitive) — no repo writer.
9. Dynamic-quotation conversion writes only the concatenated `contrato_pasajeros.nombre` for the titular (structured first/last stay null; pre-existing behaviour of the SQL conversion, not changed here).
10. Records created before this PR keep their typing **until migration 381 is applied** (§6). Applying 379 alone does not change existing rows.
11. Saving the agency or supplier form re-sends the whole form (an explicit save), so those two forms uppercase every name field on save even if only another field changed.
12. Comparative RPCs lower-case e-mail (pre-existing since migration 211) — unrelated to names.

## 6. Historical conversion — migration 381 (owner-authorised; not applied anywhere yet)

### 6.1 What it converts
Existing values become `upper(btrim(x))` (database locale; the preflight verifies accents, ñ, hyphen and apostrophe survive). Only values that actually change are written, one `UPDATE` per table, so each changed row yields one audit row. 56 cells in 27 tables:

| Area | Cells |
|---|---|
| Contracts | `ventas`: cliente\*, titular_nombre, asesor, asesor_firma_nombre, agencia_nombre\*, agencia_asesor, freelance_nombre\* · `contrato_pasajeros`: nombre, nombres, apellidos · `abonos`: cliente, recibido_por · `cuentas_por_pagar`.proveedor\* · `contrato_hoteles`/`contrato_servicios`.proveedor · `aliados_b2b`: aliado\*, contacto(†) · `facturacion`.cliente\* · `liquidacion_comisiones`/`rentabilidad`.asesor · `sillas`: asesor, agencia, pasajero/infante nombres y apellidos, responsable_menor |
| Vouchers | `vouchers`.proveedor and JSON `contenido` keys `titular`, `vendedor`, `elaboradoPor`, `proveedor` only |
| Quotations | `cotizaciones`.cliente and JSON paths `payload.cliente.nombres/apellidos`, `detalle.venta.cliente` · `cotizacion_pasajeros_aliado`.pasajeros[\*].nombres/apellidos |
| People / entities | `usuarios`, `asesores`, `crm_contactos`, `crm_leads`, `aliado_clientes`, `pe_empleados`, `web_testimonios` (public site author) → nombre · `aliados`.nombre\*/contacto(†) · `proveedores`.nombre/contacto(†) · `proveedores_datos_sensibles`.razon_social · `b2b_solicitudes`.nombre/contacto(†) · `crm_email_config`.remitente_nombre · `agencias`: razon_social\*, nombre_comercial\*, representante_legal |

\* skipped when tied to a signed/frozen record (§6.3). (†) `contacto` is left unchanged if it contains `@`, a URL, `www.` or 7+ digits. The placeholder `Sin especificar` and blanks are never changed. JSON is never uppercased wholesale: only the listed paths, every other key is byte-identical (verified by digest).

### 6.2 Historical documents that will show changed names
Contract document, ficha, estado de cuenta, plan de cobro and recibo (client, titular, passengers, advisor/signature, ally, payer/receiver, **and the agency legal name in the header**); private and shared quotation documents (client, passenger names; not the advisor); vouchers (titular, seller, "elaborado por", supplier); CRM, ally, supplier and user lists; the public testimonials page; the e-mail sender display name. Compared on 61 real pages before/after: 52 pages changed names, 9 had nothing to convert, 0 unexplained differences; amounts, dates, e-mails, phones and ids identical; after rollback every page returned to its exact previous text.

### 6.3 Boundaries (not converted; every case is recorded in `p381_priv.omitido` with its reason)
1. **Signed cuenta de cobro**: `ventas.cliente/agencia_nombre/freelance_nombre`, `aliados_b2b.aliado`, `aliados.nombre` and `agencias.razon_social/nombre_comercial` of an accepted account — the acceptance hash covers them (changing them would force re-signing). Opt-in: `set local p381.incluir_firmadas = 'SI'` (tested: converts them, integrity checks pass).
2. **Accepted #63 offer**: `cuentas_por_pagar.proveedor` (trigger `p63_cxp_protegida`). **Issued invoice**: `facturacion.cliente` when it has a number or a DIAN state.
3. **Frozen by trigger**: `contrato_condiciones`, `cotizacion_opciones` (incl. `plantilla_hija`), `cotizacion_versiones`, `cotizacion_comparativa_solicitudes` (incl. contact name), `cuenta_cobro_aceptaciones`, `p63_oferta`, `p63_aceptacion`, and inside quotations `payload.b2bAsistido`/`payload.manuales`. A hija created later from a historical frozen comparative option keeps the old spelling.
4. **Quotation economic-revision keys**: `cotizaciones.asesor` and agency/freelance inside payload/detalle — any change bumps `economico_rev` and reopens open quotations (owner decision pending).
5. **Ledgers and logs**: `asiento_lineas.tercero`, `contabilidad_movimientos.tercero`, `auditoria`, `contrato_seguimiento`, `abonos_anulados`, `crm_envio.responsable`, `registro_b2b_estado.datos`, `contrato_alojamiento_bernalo.snapshot`, `cotizacion_comparativa_validaciones.datos_cliente`.
6. **Outside the database**: `auth.users` metadata, `salesbot_wa_traspasos.nombre_perfil` (external bot), any e-mail already sent.
7. **Database-rule rejections** (e.g. payments of a contract whose financial record is pending): the row is left as typed and listed (`error_regla_base`); the preflight predicts them.

### 6.4 Safety design
Private schema `p381_priv` (no access for `public`/`anon`/`authenticated`/`service_role`, RLS forced) holds the backup (original and new value per cell, with row key and JSON path), the omitted list and digests. Everything runs in one transaction with `lock_timeout` 15 s; digests of every non-name column and of the 13 frozen tables must match before/after or the whole migration aborts. The supplier-cost trigger `trg_p63_costos_proveedores` is disabled only inside the transaction and verified restored. Rollback restores only cells whose current value is still what 381 wrote **and** that are not tied, at rollback time, to a signed cuenta de cobro, an accepted #63 offer or an issued invoice (same exclusions as the migration, read from the inventory): those stay uppercase, are marked `rechazado_protegido` and listed with their reason; an integrity fingerprint of all protected rows aborts the rollback if any protected name moved. Concurrent signatures/acceptances/invoices are serialised by table locks, and **migration 380** (mandatory, required by 381 and its rollback) adds a `BEFORE INSERT` guard on `cuenta_cobro_aceptaciones` that rejects an acceptance whose frozen names differ from the live ones at insert time (`CUENTA_COBRO_DESFASADA`, retry), so a request that read the names before 381/rollback ran and writes after it cannot persist an inconsistent acceptance; `verify_firmas_vs_nombres_381_*.sql` proves live names still equal the names frozen in accepted accounts (a frozen-table checksum alone does not). Known side effects: `abonos.rev` +1 per changed payment (informational counter); one audit row per changed row (≈1.5 KB each).

### 6.5 Local evidence
Disposable PostgreSQL, synthetic data only: lifecycle 44/44 (preflight → apply → postcheck → repeat → rollback with later-edit protection → re-apply → lock-timeout abort → role access → purge guards) with an independent oracle matching row by row over 40 tables; real production build 13/13 document controls; migration without 379 applies (preflight/postcheck show `REVISAR`); opt-in signed rows; scale run of 270 000 rows (apply 78–83 s, rollback 5 min 2 s, audit +330 048 rows); R380-1 rollback-protection lifecycle 39/39 (`pr462-correcciones-r6-2026-12-26.md`). Evidence lives outside Git; `docs/tecnico/evidencia-pr462-r6/manifest.json` holds checksums only.
