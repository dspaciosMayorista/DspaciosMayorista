// Verificación REAL de la migración 354 en un Postgres embebido (PGlite, WASM, sin Docker ni base remota) sobre la
// cadena REAL de migraciones 1→349+354 de esta rama. Cubre: preflight/354/postcheck/re-aplicación (idempotencia),
// el recorrido feliz completo (rechazar → avisar → eliminar → motivo sigue visible) y las 4 carreras pedidas por el
// dueño (rechazo-vs-aceptación en ambos sentidos, eliminar-vs-corregir en ambos sentidos), más TRUNCATE/DELETE crudo.
// pglite NO es dependencia del repo (no tocar package.json): instalar aparte (`npm i @electric-sql/pglite@0.3.14`
// en una carpeta ajena) y copiar junto a este archivo el `entorno.mjs` de `codex/vigencias-dias-semana`
// (supabase/scripts/pglite_cadena/entorno.mjs — roles/auth/storage mínimos, sin esquema de aplicación falso).
// PGlite usa una sola conexión: las "carreras" se simulan en secuencia (A confirma, luego B falla por el estado que
// A dejó, y viceversa) — prueba la lógica de exclusión mutua, no la concurrencia real de dos sesiones a la vez.
// Uso: node pglite_354_soportes_eliminar_aceptar.mjs <ruta-repo-dspacios-travel>
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ENTORNO } from "./entorno.mjs";

const repo = process.argv[2];
const mig = path.join(repo, "supabase", "migrations");
const scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const migFile = (n) => fs.readdirSync(mig).find((f) => f.startsWith(`2026060100${String(n).padStart(4, "0")}_`));
const db = new PGlite({ extensions: { uuid_ossp } });
await db.exec(ENTORNO);

let total = 0, fallos = 0;
const ok = (cond, texto) => { total++; if (!cond) { fallos++; console.log(`FALLO ${texto}`); } else console.log(`OK    ${texto}`); };
async function fila1(sql, params) { const r = await db.query(sql, params); return r.rows[0]; }
async function filas(sql, params) { const r = await db.query(sql, params); return r.rows; }
async function rpcOk(sql, params, texto, comoServidor = false) {
  try {
    if (comoServidor) await db.exec(`set role service_role;`);
    const f = await fila1(sql, params);
    if (comoServidor) await db.exec(`reset role;`);
    console.log(`OK    ${texto} -> ${JSON.stringify(f)}`); total++; return f;
  } catch (e) {
    if (comoServidor) { try { await db.exec(`reset role;`); } catch {} }
    total++; fallos++; console.log(`FALLO ${texto}: no debía lanzar — ${String(e.message).split("\n")[0]}`); return null;
  }
}
async function rpcFalla(sql, params, patron, texto, comoServidor = false) {
  try {
    if (comoServidor) await db.exec(`set role service_role;`);
    await db.query(sql, params);
    if (comoServidor) await db.exec(`reset role;`);
    total++; fallos++; console.log(`FALLO ${texto}: no lanzó excepción`); return null;
  } catch (e) {
    if (comoServidor) { try { await db.exec(`reset role;`); } catch {} }
    const msg = String(e.message);
    const bien = msg.includes(patron);
    total++; if (!bien) fallos++;
    console.log(`${bien ? "OK   " : "FALLO"} ${texto}: ${bien ? "lanzó " + patron : "mensaje inesperado: " + msg.split("\n")[0]}`);
    return bien;
  }
}

// ── cadena real 1→349 ───────────────────────────────────────────────────
for (const f of fs.readdirSync(mig).filter((x) => x.endsWith(".sql")).sort()) {
  const n = Number(f.match(/^2026060100(\d{4})_/)?.[1] ?? -1);
  if (n > 349 || n < 0) continue;
  await db.exec(leer(path.join(mig, f)));
}
console.log("base: cadena real hasta 349 aplicada\n");

// ── preflight/354/postcheck/re-apply ─────────────────────────────────────
const malas354 = (rows) => rows.filter((x) => !/^(OK|INFO|CORRECTA)$/i.test(String(x.estado ?? "")));
let pre = await filas(leer(path.join(scr, "preflight_354_soportes_eliminar_aceptar.sql")).replace(/;\s*$/, ""));
ok(pre.some((r) => r.control === "VEREDICTO" && /LISTA PARA APLICAR/.test(r.estado)), `preflight_354 dice LISTA PARA APLICAR (veredicto real: ${pre.find((r) => r.control === "VEREDICTO")?.estado})`);

await db.exec(leer(path.join(mig, migFile(354))));
console.log("\nmigración 354 aplicada sin errores\n");

if (process.env.DUMP_POST354) {
  const fns2 = [
    ["soporte_rechazar", "public.soporte_rechazar(bigint,uuid,text)"],
    ["soporte_corregir", "public.soporte_corregir(bigint,uuid,text,text,text,bigint,text)"],
    ["soporte_retirar", "public.soporte_retirar(bigint,uuid,text)"],
    ["soporte_reemplazar", "public.soporte_reemplazar(bigint,uuid,text,text,text,bigint,text)"],
    ["soporte_rechazo_aviso_reclamar", "public.soporte_rechazo_aviso_reclamar(bigint)"],
    ["soporte_rechazo_aviso_cerrar", "public.soporte_rechazo_aviso_cerrar(bigint,text,integer,text)"],
    ["f281_soportes_no_borrar", "public.f281_soportes_no_borrar()"],
    ["f281_soportes_update", "public.f281_soportes_update()"],
  ];
  for (const [label, sig] of fns2) {
    const r = await db.query(`select md5(replace(p.prosrc, chr(13), '')) as h from pg_proc p where p.oid = to_regprocedure($1)`, [sig]);
    console.log(`POST354 ${label} = ${r.rows[0]?.h}`);
  }
  await db.close();
  process.exit(0);
}

let post = await filas(leer(path.join(scr, "postcheck_354_soportes_eliminar_aceptar.sql")).replace(/;\s*$/, ""));
const malos = malas354(post);
ok(malos.length === 0, `postcheck_354 sin FALLO (${post.length} controles)${malos.length ? " — " + JSON.stringify(malos.map((m) => m.control)) : ""}`);
ok(post.find((r) => r.control === "VEREDICTO")?.estado === "CORRECTA", "postcheck_354 VEREDICTO = CORRECTA");

await db.exec(leer(path.join(mig, migFile(354))));
console.log("re-aplicación de 354 (idempotencia) sin errores\n");
post = await filas(leer(path.join(scr, "postcheck_354_soportes_eliminar_aceptar.sql")).replace(/;\s*$/, ""));
ok(malas354(post).length === 0, "postcheck_354 sin FALLO tras re-aplicar");

// ── Fixtures ──────────────────────────────────────────────────────────────
const GER = "00000000-0000-0000-0000-000000354001";
const ALLY = "00000000-0000-0000-0000-000000354002";
await db.exec(`
  insert into auth.users (id, email) values ('${GER}', 'ger354@x.test'), ('${ALLY}', 'ally354@x.test') on conflict (id) do nothing;
  insert into public.aliados (id, nombre, tipo, nit, activo) values (9354, 'Aliado 354', 'agencia', '900354001', true) on conflict (id) do nothing;
  insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
    ('${GER}', 'ger354@x.test', 'Gerente 354', 'gerencia', true, 'mayorista', null),
    ('${ALLY}', 'ally354@x.test', 'Aliado 354', 'agencia', true, 'mayorista', 9354)
  on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol, activo = excluded.activo, tenant = excluded.tenant, aliado_id = excluded.aliado_id;
`);
const contratos = ["DTM-9354", "DTM-9355", "DTM-9356", "DTM-9357", "DTM-9358", "DTM-9359"];
for (const num of contratos) {
  await db.exec(`
    insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, tipo_asesor, asesor)
    values ('${num}', 'Cliente 354', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 1000000, 'COP', 9354, 'Aliado 354', 'agencia', 'Asesor 354')
    on conflict (numero_contrato) do nothing;
    insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('${num}', 100000, 'Transferencia', 'mayorista');
  `);
}
async function nuevoSoporte(num, etiqueta) {
  const sha = createHash("sha256").update(etiqueta).digest("hex");
  const r = await fila1(
    `insert into public.contrato_soportes_pago (numero_contrato, tenant, path, nombre_original, mime, size_bytes, sha256, subido_por, vigente)
     values ($1, 'mayorista', $2, 'comprobante.pdf', 'application/pdf', 1000, $3, $4, true) returning id, path`,
    [num, `soportes-pago/${num}/${etiqueta}.pdf`, sha, ALLY],
  );
  return r;
}

console.log("\n=== Escenario 1: recorrido feliz — rechazar → avisar → eliminar → motivo sigue visible ===");
{
  const s = await nuevoSoporte(contratos[0], "s1feliz");
  const rech = await rpcOk(`select public.soporte_rechazar($1,$2,$3) as r`, [s.id, GER, "Comprobante equivocado, pertenece a otro contrato."], "soporte_rechazar (feliz)");
  const avisoId = rech?.r?.aviso_id;
  ok(avisoId != null, "soporte_rechazar devuelve aviso_id");
  const avisoAntes = await fila1(`select * from public.soporte_rechazo_aviso where id = $1`, [avisoId]);
  ok(avisoAntes?.motivo === "Comprobante equivocado, pertenece a otro contrato." && avisoAntes?.numero_contrato_al_rechazar === contratos[0], "aviso nace con el motivo y el contrato desnormalizados");

  const reclamo = await rpcOk(`select public.soporte_eliminar_reclamar($1,$2) as r`, [s.id, ALLY], "soporte_eliminar_reclamar (reserva ANTES de Storage)");
  ok(reclamo?.r?.path === s.path, "reclamar devuelve el path real (para borrar en Storage)");
  // Storage: simulado — el path "se borra" en la app; aquí solo seguimos al cierre.
  await db.query(`select public.soporte_eliminar_cerrar($1,$2)`, [s.id, ALLY]);
  const quedaFila = await filas(`select 1 from public.contrato_soportes_pago where id = $1`, [s.id]);
  ok(quedaFila.length === 0, "tras cerrar: la fila de contrato_soportes_pago desapareció (archivo+fila borrados)");

  const avisoDespues = await fila1(`select * from public.soporte_rechazo_aviso where id = $1`, [avisoId]);
  ok(avisoDespues?.motivo === "Comprobante equivocado, pertenece a otro contrato.", "el motivo SIGUE visible en el aviso aunque el soporte ya no existe");
  const reclamoCorreo = await rpcOk(`select public.soporte_rechazo_aviso_reclamar($1) as r`, [avisoId], "reintento de correo tras el borrado real (por el id duradero del aviso)");
  ok(reclamoCorreo?.r?.motivo === "Comprobante equivocado, pertenece a otro contrato." && reclamoCorreo?.r?.numero_contrato === contratos[0], "el reintento de correo trae motivo/contrato desde las columnas desnormalizadas, sin el join a la fila borrada");
  await db.query(`select public.soporte_rechazo_aviso_cerrar($1,'enviado',1,null)`, [avisoId]);

  // cerrar de nuevo (reintento tras una respuesta no confirmada) no debe fallar: no hay nada que hacer.
  await rpcOk(`select public.soporte_eliminar_cerrar($1,$2) as r`, [s.id, ALLY], "soporte_eliminar_cerrar reintentado sobre una fila ya borrada es un no-op, no un error");
}

console.log("\n=== Escenario 2: carrera — el RECHAZO gana primero; el intento de ACEPTAR después debe fallar y NO registrar el abono ===");
{
  const num = contratos[1];
  const s = await nuevoSoporte(num, "s2carrera");
  await db.query(`select public.soporte_rechazar($1,$2,$3)`, [s.id, GER, "Motivo del rechazo que gana la carrera."]);
  const abonosAntes = (await fila1(`select count(*)::int as n from public.abonos where numero_contrato = $1`, [num])).n;
  await db.exec(`set role service_role;`);  // f208_priv.actor() (dentro de registrar_abono) exige current_user = 'service_role'.
  await rpcFalla(
    `select public.registrar_abono_con_soporte($1,'mayorista',$2,50000,null,'Transferencia','ref-carrera2',current_date,false,gen_random_uuid(),null,$3)`,
    [num, GER, s.id],
    "SOPORTE_NO_VIGENTE",
    "registrar_abono_con_soporte sobre un soporte ya RECHAZADO",
  );
  await db.exec(`reset role;`);
  const abonosDespues = (await fila1(`select count(*)::int as n from public.abonos where numero_contrato = $1`, [num])).n;
  ok(abonosAntes === abonosDespues, `el abono NO se registró cuando el vínculo falló (antes=${abonosAntes}, después=${abonosDespues})`);
}

console.log("\n=== Escenario 3: carrera — la ACEPTACIÓN gana primero; el intento de RECHAZAR/RETIRAR/REEMPLAZAR después debe fallar ===");
{
  const num = contratos[2];
  const s = await nuevoSoporte(num, "s3carrera");
  await db.exec(`set role service_role;`);
  const acept = await rpcOk(
    `select public.registrar_abono_con_soporte($1,'mayorista',$2,50000,null,'Transferencia','ref-carrera3',current_date,false,gen_random_uuid(),null,$3) as r`,
    [num, GER, s.id],
    "registrar_abono_con_soporte (aceptación real, misma transacción)",
  );
  await db.exec(`reset role;`);
  ok(acept?.r?.estado === "registrado" || acept?.r?.estado === "ya_registrado", `registrar_abono_moneda reportó estado=${acept?.r?.estado}`);
  const fila = await fila1(`select abono_id, aceptado_en, aceptado_por from public.contrato_soportes_pago where id = $1`, [s.id]);
  ok(fila?.abono_id != null && fila?.aceptado_por === GER, "el soporte quedó vinculado (abono_id/aceptado_por) en la MISMA llamada que registró el abono");

  await rpcFalla(`select public.soporte_rechazar($1,$2,$3)`, [s.id, GER, "intento tardío de rechazo"], "SOPORTE_ACEPTADO", "soporte_rechazar sobre un soporte ya ACEPTADO");
  await rpcFalla(`select public.soporte_retirar($1,$2,$3)`, [s.id, ALLY, "intento tardío de retiro"], "SOPORTE_ACEPTADO", "soporte_retirar sobre un soporte ya ACEPTADO");
  await rpcFalla(`select public.soporte_reemplazar($1,$2,$3,$4,$5,$6,$7)`, [s.id, ALLY, `soportes-pago/${num}/reemplazo.pdf`, "reemplazo.pdf", "application/pdf", 1000, "shareemplazo3"], "SOPORTE_ACEPTADO", "soporte_reemplazar sobre un soporte ya ACEPTADO");
  // Este soporte nunca fue rechazado (quedó aceptado directo desde vigente) — el motivo real por el que eliminar_reclamar
  // lo rechaza es "no está rechazado" (chequeo que corre antes que el de abono_id en la función), no "ya aceptado"; ambos
  // igual de correctos, pero SOPORTE_NO_RECHAZADO es el que de verdad aplica a este caso concreto.
  await rpcFalla(`select public.soporte_eliminar_reclamar($1,$2)`, [s.id, ALLY], "SOPORTE_NO_RECHAZADO", "soporte_eliminar_reclamar sobre un soporte ya ACEPTADO (nunca rechazado)");

  // Defensa en profundidad: un DELETE crudo (fuera de soporte_eliminar_cerrar) sobre un soporte ACEPTADO debe seguir bloqueado por el trigger.
  await rpcFalla(`delete from public.contrato_soportes_pago where id = $1`, [s.id], "SOPORTE_NO_SE_BORRA", "DELETE crudo sobre un soporte ACEPTADO (trigger f281_soportes_no_borrar)");
}

console.log("\n=== Escenario 4: carrera — CORREGIR gana primero; el intento de ELIMINAR después debe fallar (no borra el archivo de la corrección) ===");
{
  const num = contratos[3];
  const s = await nuevoSoporte(num, "s4carrera");
  await db.query(`select public.soporte_rechazar($1,$2,$3)`, [s.id, GER, "rechazo para forzar corrección"]);
  await rpcOk(
    `select public.soporte_corregir($1,$2,$3,$4,$5,$6,$7) as r`,
    [s.id, ALLY, `soportes-pago/${num}/corregido.pdf`, "corregido.pdf", "application/pdf", 1200, createHash("sha256").update("s4corregido").digest("hex")],
    "soporte_corregir (gana la carrera)",
  );
  await rpcFalla(`select public.soporte_eliminar_reclamar($1,$2)`, [s.id, ALLY], "SOPORTE_YA_CORREGIDO", "soporte_eliminar_reclamar sobre un soporte YA CORREGIDO");
  const sigueExistiendo = await filas(`select 1 from public.contrato_soportes_pago where id = $1`, [s.id]);
  ok(sigueExistiendo.length === 1, "el soporte rechazado original sigue existiendo (no se borró su fila ni, por extensión, la de la corrección)");
}

console.log("\n=== Escenario 5: carrera — ELIMINAR (reclamar) gana primero; el intento de CORREGIR después debe fallar ===");
{
  const num = contratos[4];
  const s = await nuevoSoporte(num, "s5carrera");
  await db.query(`select public.soporte_rechazar($1,$2,$3)`, [s.id, GER, "rechazo para forzar eliminar"]);
  await rpcOk(`select public.soporte_eliminar_reclamar($1,$2) as r`, [s.id, ALLY], "soporte_eliminar_reclamar (gana la carrera)");
  await rpcFalla(
    `select public.soporte_corregir($1,$2,$3,$4,$5,$6,$7)`,
    [s.id, ALLY, `soportes-pago/${num}/tarde.pdf`, "tarde.pdf", "application/pdf", 1200, "s5tarde"],
    "SOPORTE_EN_ELIMINACION",
    "soporte_corregir sobre un soporte con ELIMINACIÓN ya reservada",
  );
  // Idempotencia del reclamo: reintentar debe devolver el mismo path sin re-validar desde cero.
  const r1 = await fila1(`select eliminacion_iniciada_en, path from public.contrato_soportes_pago where id = $1`, [s.id]);
  const reclamo2 = await rpcOk(`select public.soporte_eliminar_reclamar($1,$2) as r`, [s.id, ALLY], "reintento de soporte_eliminar_reclamar (idempotente, simula un fallo de Storage)");
  const r2 = await fila1(`select eliminacion_iniciada_en, path from public.contrato_soportes_pago where id = $1`, [s.id]);
  ok(reclamo2?.r?.path === r1.path && r1.eliminacion_iniciada_en?.valueOf() === r2.eliminacion_iniciada_en?.valueOf(), "reintentar reclamar no re-valida ni cambia la marca de tiempo (mismo path, misma reserva)");
  await db.query(`select public.soporte_eliminar_cerrar($1,$2)`, [s.id, ALLY]);
}

console.log("\n=== Defensa en profundidad adicional: TRUNCATE sigue bloqueado sin excepción ===");
await rpcFalla(`truncate public.contrato_soportes_pago cascade`, [], "SOPORTE_NO_SE_BORRA", "TRUNCATE sobre contrato_soportes_pago (sigue bloqueado, incluso tras 354 y con CASCADE por el FK de soporte_rechazo_aviso)");

console.log("\n=== DELETE crudo sobre un soporte NUNCA reservado (pendiente) también sigue bloqueado ===");
{
  const s = await nuevoSoporte(contratos[5], "s6nuncareservado");
  await rpcFalla(`delete from public.contrato_soportes_pago where id = $1`, [s.id], "SOPORTE_NO_SE_BORRA", "DELETE crudo sobre un soporte vigente (nunca reclamado)");
}

console.log("\n=== Escenario 6 (pedido del dueño): el DTM se REUTILIZA para un contrato y aliado distintos — el aviso del aliado viejo NO debe llegar al nuevo, ni por portal ni por correo ===");
{
  const ALLY2 = "00000000-0000-0000-0000-000000354003";
  await db.exec(`
    insert into auth.users (id, email) values ('${ALLY2}', 'ally354b@x.test') on conflict (id) do nothing;
    insert into public.aliados (id, nombre, tipo, nit, activo) values (9361, 'Aliado 354 Nuevo', 'agencia', '900354002', true) on conflict (id) do nothing;
    insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
      ('${ALLY2}', 'ally354b@x.test', 'Aliado 354 Nuevo', 'agencia', true, 'mayorista', 9361)
    on conflict (id) do update set aliado_id = excluded.aliado_id;
    insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, tipo_asesor, asesor)
    values ('DTM-9360', 'Cliente Viejo', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 1000000, 'COP', 9354, 'Aliado 354', 'agencia', 'Asesor 354')
    on conflict (numero_contrato) do nothing;
    insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('DTM-9360', 100000, 'Transferencia', 'mayorista');
  `);
  const uidViejo = (await fila1(`select contrato_uid from public.ventas where numero_contrato = 'DTM-9360'`)).contrato_uid;

  const s = await nuevoSoporte("DTM-9360", "s6reuso");
  const rech = await rpcOk(`select public.soporte_rechazar($1,$2,$3) as r`, [s.id, GER, "Soporte del aliado viejo."], "soporte_rechazar sobre el contrato que luego se reutiliza");
  const avisoViejoId = rech?.r?.aviso_id;
  const avisoFila = await fila1(`select contrato_uid, aliado_id, numero_contrato_al_rechazar from public.soporte_rechazo_aviso where id = $1`, [avisoViejoId]);
  ok(avisoFila?.contrato_uid === uidViejo && avisoFila?.aliado_id === 9354, "el aviso quedó snapshoteado con el contrato_uid y el aliado_id del contrato VIEJO");

  // Simula la reutilización real del DTM: el contrato viejo se cierra/elimina y el número se reasigna a un contrato nuevo, de OTRO aliado.
  await db.query(`delete from public.abonos where numero_contrato = 'DTM-9360'`);
  await db.query(`delete from public.ventas where numero_contrato = 'DTM-9360'`);
  await db.exec(`
    insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, tipo_asesor, asesor)
    values ('DTM-9360', 'Cliente Nuevo', 'mayorista', 'CARTAGENA', current_date + 60, 'confirmado', 2000000, 'COP', 9361, 'Aliado 354 Nuevo', 'agencia', 'Asesor 354 Nuevo');
  `);
  const uidNuevo = (await fila1(`select contrato_uid from public.ventas where numero_contrato = 'DTM-9360'`)).contrato_uid;
  ok(uidNuevo !== uidViejo, "el DTM reutilizado tiene un contrato_uid NUEVO, distinto del viejo (confirma que es un contrato distinto bajo el mismo número)");

  // Lectura del PORTAL — misma condición exacta que avisosRechazoPortal() en lib/soportes/servidor.ts (subido_por/b2b_usuario_id/aliado_id, NUNCA por numero_contrato).
  const comoAliadoViejo = await filas(
    `select id from public.soporte_rechazo_aviso where tenant = 'mayorista' and (subido_por = $1 or b2b_usuario_id = $1 or aliado_id = $2)`,
    [ALLY, 9354],
  );
  ok(comoAliadoViejo.some((r) => r.id === avisoViejoId), "el aliado VIEJO (dueño real del aviso) todavía lo ve en su lista del portal");

  const comoAliadoNuevo = await filas(
    `select id from public.soporte_rechazo_aviso where tenant = 'mayorista' and (subido_por = $1 or b2b_usuario_id = $1 or aliado_id = $2)`,
    [ALLY2, 9361],
  );
  ok(!comoAliadoNuevo.some((r) => r.id === avisoViejoId), "el aliado NUEVO (dueño actual del DTM reutilizado) NO ve el aviso del aliado viejo en el portal");

  // Reintento de correo — f354_destinatarios_rechazo debe seguir resolviendo al aliado VIEJO, nunca al nuevo dueño del DTM.
  const destinatarios = await filas(`select usuario_id, email from public.f354_destinatarios_rechazo($1)`, [avisoViejoId]);
  ok(destinatarios.some((d) => d.usuario_id === ALLY) && !destinatarios.some((d) => d.usuario_id === ALLY2), "el reintento de correo (f354_destinatarios_rechazo) resuelve al aliado viejo, nunca al nuevo dueño del DTM reutilizado");
}

console.log(`\nRESULTADO: ${total - fallos}/${total} OK, ${fallos} FALLO`);
await db.close();
process.exit(fallos ? 1 : 0);
