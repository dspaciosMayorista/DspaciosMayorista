// Prueba pedida por el dueño: un aviso de rechazo que YA EXISTÍA antes de aplicar la migración 354 (insertado por la
// 345, que solo escribía `soporte_id` — sin columnas desnormalizadas) debe recibir, en el BACKFILL de la propia 354,
// una identidad (`contrato_uid`/`aliado_id`/`b2b_usuario_id`) que nunca se deduzca de quien hoy sea dueño del mismo
// DTM, si ese DTM se reutilizó (#75/287) ENTRE el momento del rechazo histórico y el momento en que la 354 se aplica.
// Siembra el caso ANTES de aplicar la 354 (orden exigido por el dueño), luego aplica la 354 y comprueba que:
//   1) la migración termina sin error (no lanza sobre la fila ambigua);
//   2) el aviso queda con contrato_uid/aliado_id/b2b_usuario_id en NULL (nunca el del aliado nuevo);
//   3) el aviso NO aparece ni para el aliado viejo ni para el aliado nuevo en la consulta del portal
//      (avisosRechazoPortal exige contrato_uid is not null);
//   4) f354_destinatarios_rechazo devuelve CERO destinatarios para ese aviso;
//   5) la fila se CONSERVA (no se borra) con su motivo/tenant/nombre_original/subido_por correctos (esos sí se
//      pueden demostrar siempre, por la FK inmutable soporte_id -> contrato_soportes_pago.id).
// Uso: node pglite_354_historico_reuso.mjs <ruta-repo-dspacios-travel>
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ENTORNO } from "./entorno.mjs";

const repo = process.argv[2];
const mig = path.join(repo, "supabase", "migrations");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const migFile = (n) => fs.readdirSync(mig).find((f) => f.startsWith(`2026060100${String(n).padStart(4, "0")}_`));
const db = new PGlite({ extensions: { uuid_ossp } });
await db.exec(ENTORNO);

let total = 0, fallos = 0;
const ok = (cond, texto) => { total++; if (!cond) { fallos++; console.log(`FALLO ${texto}`); } else console.log(`OK    ${texto}`); };
async function fila1(sql, params) { const r = await db.query(sql, params); return r.rows[0]; }
async function filas(sql, params) { const r = await db.query(sql, params); return r.rows; }

// ── cadena real 1→349 (SIN la 354 todavía) ────────────────────────────────
for (const f of fs.readdirSync(mig).filter((x) => x.endsWith(".sql")).sort()) {
  const n = Number(f.match(/^2026060100(\d{4})_/)?.[1] ?? -1);
  if (n > 349 || n < 0) continue;
  await db.exec(leer(path.join(mig, f)));
}
console.log("base: cadena real hasta 349 aplicada (354 todavía NO)\n");

// ── Fixtures: aliado VIEJO + contrato VIEJO (creado hace 10 días) ─────────
const GER = "00000000-0000-0000-0000-000000354101";
const ALLY_VIEJO = "00000000-0000-0000-0000-000000354102";
const ALLY_NUEVO = "00000000-0000-0000-0000-000000354103";
await db.exec(`
  insert into auth.users (id, email) values ('${GER}', 'ger354h@x.test'), ('${ALLY_VIEJO}', 'viejo354h@x.test'), ('${ALLY_NUEVO}', 'nuevo354h@x.test');
  insert into public.aliados (id, nombre, tipo, nit, activo) values (9401, 'Aliado Viejo 354h', 'agencia', '900354101', true), (9402, 'Aliado Nuevo 354h', 'agencia', '900354102', true);
  insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
    ('${GER}', 'ger354h@x.test', 'Gerente 354h', 'gerencia', true, 'mayorista', null),
    ('${ALLY_VIEJO}', 'viejo354h@x.test', 'Aliado Viejo 354h', 'agencia', true, 'mayorista', 9401),
    ('${ALLY_NUEVO}', 'nuevo354h@x.test', 'Aliado Nuevo 354h', 'agencia', true, 'mayorista', 9402)
  on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol, activo = excluded.activo, tenant = excluded.tenant, aliado_id = excluded.aliado_id;
  insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, tipo_asesor, asesor, created_at)
  values ('DTM-9401', 'Cliente Viejo Historico', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 1000000, 'COP', 9401, 'Aliado Viejo 354h', 'agencia', 'Asesor 354h', now() - interval '10 days');
  insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('DTM-9401', 100000, 'Transferencia', 'mayorista');
`);
const uidViejo = (await fila1(`select contrato_uid from public.ventas where numero_contrato = 'DTM-9401'`)).contrato_uid;

const sha = createHash("sha256").update("historico354").digest("hex");
const soporte = await fila1(
  `insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, vigente)
   values ('DTM-9401', 'mayorista', 'soportes-pago/DTM-9401/historico.pdf', 'historico.pdf', 'application/pdf', 1000, $1, $2, true) returning id`,
  [sha, ALLY_VIEJO],
);

// Rechazo con la función de la 345 (TAL CUAL existía antes de la 354): solo inserta soporte_id en soporte_rechazo_aviso.
await db.query(`select public.soporte_rechazar($1, $2, $3)`, [soporte.id, GER, "Motivo histórico, anterior a la 354."]);
const avisoHistPre = await fila1(`select * from public.soporte_rechazo_aviso where soporte_id = $1`, [soporte.id]);
ok(avisoHistPre != null && avisoHistPre.numero_contrato_al_rechazar === undefined, "el aviso histórico nace con el esquema VIEJO de la 345 (solo soporte_id, sin columnas desnormalizadas)");
console.log(`   (aviso pre-354: estado=${avisoHistPre.estado}, creado_en=${avisoHistPre.creado_en})`);

// ── Entre el rechazo histórico y la aplicación de la 354: el contrato VIEJO se elimina y el DTM se reutiliza ──
await db.query(`delete from public.abonos where numero_contrato = 'DTM-9401'`);
await db.query(`delete from public.ventas where numero_contrato = 'DTM-9401'`);
await db.exec(`
  insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, tipo_asesor, asesor, created_at)
  values ('DTM-9401', 'Cliente Nuevo Historico', 'mayorista', 'CARTAGENA', current_date + 60, 'confirmado', 3000000, 'COP', 9402, 'Aliado Nuevo 354h', 'agencia', 'Asesor Nuevo 354h', now());
`);
const uidNuevo = (await fila1(`select contrato_uid from public.ventas where numero_contrato = 'DTM-9401'`)).contrato_uid;
ok(uidNuevo !== uidViejo, "el DTM-9401 reutilizado antes de aplicar la 354 tiene un contrato_uid NUEVO, distinto del viejo");

// ── AHORA se aplica la 354 (con el backfill ya corregido) ────────────────
let migroOk = true, migroErr = null;
try {
  await db.exec(leer(path.join(mig, migFile(354))));
} catch (e) { migroOk = false; migroErr = String(e.message).split("\n")[0]; }
ok(migroOk, `la migración 354 termina SIN ERROR aun con el aviso histórico ambiguo${migroErr ? " — " + migroErr : ""}`);
if (!migroOk) { console.log(`\nRESULTADO: ${total - fallos}/${total} OK, ${fallos} FALLO`); await db.close(); process.exit(1); }

const avisoHistPost = await fila1(`select id, contrato_uid, aliado_id, b2b_usuario_id, subido_por, tenant, nombre_original, motivo, numero_contrato_al_rechazar from public.soporte_rechazo_aviso where soporte_id = $1`, [soporte.id]);
console.log(`   (aviso post-354: ${JSON.stringify(avisoHistPost)})`);

ok(avisoHistPost != null, "el aviso histórico SIGUE existiendo (nunca se borra, el motivo no es secreto)");
ok(avisoHistPost?.contrato_uid === null, "contrato_uid quedó NULL (nunca el del aliado NUEVO, que es lo que un backfill ingenuo habría puesto)");
ok(avisoHistPost?.aliado_id === null, "aliado_id quedó NULL (nunca 9402, el aliado nuevo)");
ok(avisoHistPost?.b2b_usuario_id === null, "b2b_usuario_id quedó NULL");
ok(avisoHistPost?.subido_por === ALLY_VIEJO, "subido_por SÍ se pudo fijar correctamente (FK inmutable soporte_id -> contrato_soportes_pago.id, nunca ambigua)");
ok(avisoHistPost?.motivo === "Motivo histórico, anterior a la 354.", "el motivo se conservó correctamente");
ok(avisoHistPost?.tenant === "mayorista" && avisoHistPost?.nombre_original === "historico.pdf" && avisoHistPost?.numero_contrato_al_rechazar === "DTM-9401", "tenant/nombre_original/numero_contrato_al_rechazar (etiqueta histórica) se fijaron correctamente");

// ── Nunca se muestra ni se reenvía ────────────────────────────────────────
const comoViejo = await filas(
  `select id from public.soporte_rechazo_aviso where tenant = 'mayorista' and contrato_uid is not null and (subido_por = $1 or b2b_usuario_id = $1 or aliado_id = $2)`,
  [ALLY_VIEJO, 9401],
);
ok(!comoViejo.some((r) => r.id === avisoHistPost.id), "el aviso histórico NO aparece en la consulta del portal (avisosRechazoPortal) ni para el aliado VIEJO, pese a ser el dueño original y seguir identificado por subido_por");
const comoNuevo = await filas(
  `select id from public.soporte_rechazo_aviso where tenant = 'mayorista' and contrato_uid is not null and (subido_por = $1 or b2b_usuario_id = $1 or aliado_id = $2)`,
  [ALLY_NUEVO, 9402],
);
ok(!comoNuevo.some((r) => r.id === avisoHistPost.id), "el aviso histórico NO aparece en la consulta del portal para el aliado NUEVO (dueño actual del DTM reutilizado)");

const destinatarios = await filas(`select usuario_id from public.f354_destinatarios_rechazo($1)`, [avisoHistPost.id]);
ok(destinatarios.length === 0, `f354_destinatarios_rechazo devuelve CERO destinatarios para el aviso histórico ambiguo (trajo ${destinatarios.length})`);

// ── Regresión rápida: el postcheck sigue en verde después de todo esto ───
const scr = path.join(repo, "supabase", "scripts");
const post = (await db.query(leer(path.join(scr, "postcheck_354_soportes_eliminar_aceptar.sql")).replace(/;\s*$/, ""))).rows;
const malos = post.filter((x) => !/^(OK|INFO|CORRECTA)$/i.test(String(x.estado ?? "")));
ok(malos.length === 0, `postcheck_354 sigue sin FALLO después del escenario histórico (${post.length} controles)`);

console.log(`\nRESULTADO: ${total - fallos}/${total} OK, ${fallos} FALLO`);
await db.close();
process.exit(fallos ? 1 : 0);
