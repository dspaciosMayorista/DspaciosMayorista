// PR #463 — CARRERAS REALES entre conexiones distintas de PostgreSQL (no simulaciones secuenciales).
// Cada sesión es un `psql` independiente (un backend de PostgreSQL propio) que se mantiene abierto; el orden se controla ABRIENDO una transacción en una sesión (sin confirmarla), lanzando la
// operación contraria en otra sesión (que debe quedar BLOQUEADA esperando el candado de fila: se comprueba en pg_stat_activity desde una tercera conexión), y confirmando después.
// Casos: aceptar-vs-rechazar (ambos órdenes), eliminar-vs-corregir (ambos órdenes), doble aceptación del mismo soporte con dos operaciones, y doble pulsación de la MISMA operación.
// Trabaja SOLO sobre copias desechables de la plantilla (create database … template). Uso:  node carreras_463.mjs <contenedor> <plantilla> <salida.json>
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const [CT = "p463_pg", PLANTILLA = "plantilla463", SALIDA] = process.argv.slice(2);
if (!SALIDA) throw new Error("Uso: node carreras_463.mjs <contenedor> <plantilla> <salida.json>");
const ARGS = (db, extra = []) => ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", db, "-X", "-q", "-A", "-t", ...extra];
const sqlSync = (db, q) => execFileSync("docker", ARGS(db, ["-v", "ON_ERROR_STOP=1"]), { input: q, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

class Sesion {
  constructor(nombre, db) {
    this.nombre = nombre; this.n = 0; this.buf = ""; this.err = ""; this.pend = new Map();
    this.p = spawn("docker", ARGS(db), { stdio: ["pipe", "pipe", "pipe"] });
    this.p.stdout.on("data", (d) => { this.buf += d; this.revisar(); });
    this.p.stderr.on("data", (d) => { this.err += d; });
    this.p.stdin.write("set role service_role;\n");
  }
  revisar() {
    for (const [id, res] of this.pend) if (this.buf.includes(`@@fin${id}@@`)) { this.pend.delete(id); res(); }
  }
  /** Envía SQL y resuelve cuando psql termina de procesarlo (si la sentencia queda BLOQUEADA, la promesa queda pendiente). Devuelve {salida, error}. */
  enviar(sql) {
    const id = ++this.n; this.buf = ""; this.err = "";
    const hecho = new Promise((res) => this.pend.set(id, res)).then(async () => { await dormir(150); const r = { salida: this.buf.split(`@@fin${id}@@`)[0].trim(), error: this.err.trim() }; return r; });
    this.p.stdin.write(`${sql}\n\\echo @@fin${id}@@\n`);
    return hecho;
  }
  cerrar() { try { this.p.stdin.end(); } catch { /* ya cerrada */ } }
}

let seq = 0;
async function conCopia(fn) {
  const db = `race463_${process.pid}_${++seq}`;
  sqlSync("postgres", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${PLANTILLA}' and pid <> pg_backend_pid()`);
  sqlSync("postgres", `create database ${db} template ${PLANTILLA}`);
  try { return await fn(db); } finally {
    try { sqlSync("postgres", `drop database if exists ${db} with (force)`); } catch { /* limpieza best-effort */ }
  }
}

const G = "00000000-0000-0000-0000-0000004630a1";   // gerencia mayorista
const A = "00000000-0000-0000-0000-0000004630a2";   // agencia Alfa
const NUM = "DTM-9501";
const SIEMBRA = `
  insert into auth.users (id, email) values ('${G}', 'g463@x.test'), ('${A}', 'a463@x.test') on conflict do nothing;
  insert into public.aliados (id, nombre, tipo, nit, activo) values (9501, 'Agencia Carreras 463', 'agencia', '900463501', true) on conflict (id) do nothing;
  insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values
    ('${G}', 'g463@x.test', 'Gerencia 463', 'gerencia', true, 'mayorista', null), ('${A}', 'a463@x.test', 'Agencia 463', 'agencia', true, 'mayorista', 9501)
    on conflict (id) do update set rol = excluded.rol, activo = true, tenant = excluded.tenant, aliado_id = excluded.aliado_id;
  insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, freelance_nombre, tipo_asesor, asesor)
    values ('${NUM}', 'Cliente carreras', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 1000000, 'COP', 9501, 'Agencia Carreras 463', null, 'agencia', 'Asesor 463');
  insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) values ('${NUM}', 100000, 'Transferencia', 'mayorista'), ('${NUM}', 100000, 'Transferencia', 'mayorista');
`;
const sha = (c) => c.repeat(64).slice(0, 64);
const registrarSoporte = (db, n) => Number(JSON.parse(sqlSync(db, `set role service_role; select public.soporte_registrar('${NUM}', '${A}', 'soportes/${NUM}/car-${n}.pdf', 'car-${n}.pdf', 'application/pdf', 1000, '${sha(String(n % 10))}')`).split("\n").at(-1)).id);
const estadoSoporte = (db, id) => sqlSync(db, `select coalesce(abono_id::text,'-') || '|' || vigente || '|' || coalesce(motivo_retiro,'-') || '|' || (eliminacion_iniciada_en is not null) || '|' || coalesce((select count(*)::text from public.contrato_soportes_pago c where c.corrige_id = ${id}), '0') from public.contrato_soportes_pago where id = ${id}`).split("|");
const nAbonos = (db) => Number(sqlSync(db, `select count(*) from public.abonos where numero_contrato = '${NUM}'`));
const registrarAbono = (op, soporte, monto = 50000) => `select public.registrar_abono_con_soporte('${NUM}', 'mayorista', '${G}', ${monto}, null, 'Transferencia', 'carrera', current_date, false, '${op}', null, ${soporte});`;

async function bloqueada(db, patron, intentos = 40) {
  for (let i = 0; i < intentos; i++) {
    const n = Number(sqlSync(db, `select count(*) from pg_stat_activity where datname = '${db}' and wait_event_type = 'Lock' and state = 'active' and query like '%${patron}%' and pid <> pg_backend_pid()`));
    if (n >= 1) return true;
    await dormir(150);
  }
  return false;
}

const resultados = [];
async function caso(id, descripcion, fn) {
  let r;
  try { r = await conCopia(fn); } catch (e) { r = { ok: false, detalle: `EXCEPCIÓN: ${String(e.stack || e).slice(0, 600)}` }; }
  resultados.push({ id, descripcion, ...r });
  console.log(`${r.ok ? "OK    " : "FALLÓ "} ${id} · ${descripcion}\n         ${r.detalle}`);
}
const todo = (...conds) => conds.every(Boolean);

// ── R1: el equipo ACEPTA (B) mientras otra persona RECHAZA (A) el mismo soporte ──────────────────────────────────────────────────
await caso("R1a", "RECHAZAR primero (sin confirmar) y ACEPTAR después: la aceptación queda bloqueada, y al confirmarse el rechazo falla con «no vigente» SIN registrar el abono", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 1); const antes = nAbonos(db);
  const a = new Sesion("A-rechaza", db), b = new Sesion("B-acepta", db);
  try {
    await a.enviar(`begin; select public.soporte_rechazar(${s}, '${G}', 'no corresponde');`);
    const pb = b.enviar(registrarAbono(randomUUID(), s));
    const esperaba = await bloqueada(db, "registrar_abono_con_soporte");
    await a.enviar("commit;");
    const rb = await pb;
    const est = estadoSoporte(db, s);
    const ok = todo(esperaba, /SOPORTE_NO_VIGENTE/.test(rb.error), nAbonos(db) === antes, est[0] === "-", est[2] === "rechazo");
    return { ok, detalle: `B bloqueada=${esperaba}; error de B: ${rb.error.split("\n")[0].slice(0, 110)}; abonos ${antes}→${nAbonos(db)}; soporte=${est.join("|")}` };
  } finally { a.cerrar(); b.cerrar(); }
});
await caso("R1b", "ACEPTAR primero (sin confirmar) y RECHAZAR después: el rechazo queda bloqueado, y al confirmarse la aceptación el rechazo falla con «aceptado»; el abono y el vínculo quedan", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 2); const antes = nAbonos(db);
  const a = new Sesion("A-rechaza", db), b = new Sesion("B-acepta", db);
  try {
    await b.enviar(`begin; ${registrarAbono(randomUUID(), s)}`);
    const pa = a.enviar(`select public.soporte_rechazar(${s}, '${G}', 'tarde');`);
    const esperaba = await bloqueada(db, "soporte_rechazar");
    await b.enviar("commit;");
    const ra = await pa;
    const est = estadoSoporte(db, s);
    const ok = todo(esperaba, /SOPORTE_ACEPTADO/.test(ra.error), nAbonos(db) === antes + 1, est[0] !== "-", est[1] === "true", est[2] === "-");
    return { ok, detalle: `A bloqueada=${esperaba}; error de A: ${ra.error.split("\n")[0].slice(0, 110)}; abonos ${antes}→${nAbonos(db)}; soporte=${est.join("|")}` };
  } finally { a.cerrar(); b.cerrar(); }
});

// ── R2: el aliado ELIMINA (reserva) un rechazado mientras CORRIGE el mismo ───────────────────────────────────────────────────────
// El archivo corregido debe tener contenido DISTINTO al rechazado (los soportes de la prueba usan sha de 0-9; este usa «a»).
const corregir = (id, n) => `select public.soporte_corregir(${id}, '${A}', 'soportes/${NUM}/corr-${n}.pdf', 'corr-${n}.pdf', 'application/pdf', 1000, '${sha("a")}');`;
const rechazarYa = (db, s) => sqlSync(db, `set role service_role; select public.soporte_rechazar(${s}, '${G}', 'mal archivo')`);
await caso("R2a", "ELIMINAR (reserva sin confirmar) y CORREGIR después: la corrección queda bloqueada y, al confirmarse la reserva, falla; no hay fila de corrección", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 3); rechazarYa(db, s);
  const a = new Sesion("A-elimina", db), b = new Sesion("B-corrige", db);
  try {
    await a.enviar(`begin; select public.soporte_eliminar_reclamar(${s}, '${A}');`);
    const pb = b.enviar(corregir(s, 31));
    const esperaba = await bloqueada(db, "soporte_corregir");
    await a.enviar("commit;");
    const rb = await pb; const est = estadoSoporte(db, s);
    const ok = todo(esperaba, rb.error.length > 0, !/corr-31/.test(sqlSync(db, `select string_agg(path, ',') from public.contrato_soportes_pago`)), est[3] === "true", est[4] === "0");
    return { ok, detalle: `B bloqueada=${esperaba}; error de B: ${rb.error.split("\n")[0].slice(0, 120)}; soporte=${est.join("|")} (reservado=${est[3]}, correcciones=${est[4]})` };
  } finally { a.cerrar(); b.cerrar(); }
});
await caso("R2b", "CORREGIR (sin confirmar) y ELIMINAR después: la reserva queda bloqueada y, al confirmarse la corrección, falla con «ya corregido»; la fila NO se reserva ni se borra", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 4); rechazarYa(db, s);
  const a = new Sesion("A-elimina", db), b = new Sesion("B-corrige", db);
  try {
    const rBegin = await b.enviar(`begin; ${corregir(s, 41)}`);
    if (rBegin.error) throw new Error("la corrección de B no debía fallar: " + rBegin.error);
    const pa = a.enviar(`select public.soporte_eliminar_reclamar(${s}, '${A}');`);
    const esperaba = await bloqueada(db, "soporte_eliminar_reclamar");
    await b.enviar("commit;");
    const ra = await pa; const est = estadoSoporte(db, s);
    const ok = todo(esperaba, /SOPORTE_YA_CORREGIDO/.test(ra.error), est[3] === "false", est[4] === "1", Number(sqlSync(db, `select count(*) from public.contrato_soportes_pago where id = ${s}`)) === 1);
    return { ok, detalle: `A bloqueada=${esperaba}; error de A: ${ra.error.split("\n")[0].slice(0, 110)}; soporte=${est.join("|")}` };
  } finally { a.cerrar(); b.cerrar(); }
});
await caso("R2c", "ELIMINAR (reserva confirmada) y luego intentar ACEPTAR ese soporte con otra sesión: no es vigente → rechazado; no hay abono", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 5); rechazarYa(db, s); const antes = nAbonos(db);
  const a = new Sesion("A-elimina", db), b = new Sesion("B-acepta", db);
  try {
    await a.enviar(`begin; select public.soporte_eliminar_reclamar(${s}, '${A}');`);
    const pb = b.enviar(registrarAbono(randomUUID(), s));
    const esperaba = await bloqueada(db, "registrar_abono_con_soporte");
    await a.enviar("commit;");
    const rb = await pb;
    const ok = todo(esperaba, /SOPORTE_NO_VIGENTE/.test(rb.error), nAbonos(db) === antes);
    return { ok, detalle: `B bloqueada=${esperaba}; error de B: ${rb.error.split("\n")[0].slice(0, 110)}; abonos ${antes}→${nAbonos(db)}` };
  } finally { a.cerrar(); b.cerrar(); }
});

// ── R3: dos aceptaciones del MISMO soporte con operaciones distintas; R4: la MISMA operación dos veces (doble pulsación) ─────────────
await caso("R3", "dos aceptaciones del mismo soporte con OPERACIONES distintas: gana la primera; la segunda falla con «ya vinculado» y NO registra su abono", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 6); const antes = nAbonos(db);
  const a = new Sesion("A", db), b = new Sesion("B", db);
  try {
    await a.enviar(`begin; ${registrarAbono(randomUUID(), s, 51000)}`);
    const pb = b.enviar(registrarAbono(randomUUID(), s, 52000));
    const esperaba = await bloqueada(db, "registrar_abono_con_soporte");
    await a.enviar("commit;");
    const rb = await pb; const est = estadoSoporte(db, s);
    const vinculos = Number(sqlSync(db, `select count(*) from public.contrato_soportes_pago where abono_id is not null and numero_contrato = '${NUM}'`));
    const ok = todo(esperaba, /SOPORTE_YA_ACEPTADO/.test(rb.error), nAbonos(db) === antes + 1, vinculos === 1, est[0] !== "-");
    return { ok, detalle: `B bloqueada=${esperaba}; error de B: ${rb.error.split("\n")[0].slice(0, 110)}; abonos ${antes}→${nAbonos(db)}; vínculos=${vinculos}` };
  } finally { a.cerrar(); b.cerrar(); }
});
await caso("R4", "la MISMA operación enviada dos veces a la vez (doble pulsación): un solo abono y un solo vínculo; la segunda responde «ya registrado» sin error", async (db) => {
  sqlSync(db, SIEMBRA); const s = registrarSoporte(db, 7); const antes = nAbonos(db); const op = randomUUID();
  const a = new Sesion("A", db), b = new Sesion("B", db);
  try {
    await a.enviar(`begin; ${registrarAbono(op, s)}`);
    const pb = b.enviar(registrarAbono(op, s));
    const esperaba = await bloqueada(db, "registrar_abono_con_soporte");
    await a.enviar("commit;");
    const rb = await pb;
    const vinculos = Number(sqlSync(db, `select count(*) from public.contrato_soportes_pago where abono_id is not null and numero_contrato = '${NUM}'`));
    const ok = todo(esperaba, rb.error === "", /ya_registrado/.test(rb.salida), nAbonos(db) === antes + 1, vinculos === 1);
    return { ok, detalle: `B bloqueada=${esperaba}; salida de B: ${rb.salida.slice(0, 70)}; error: «${rb.error}»; abonos ${antes}→${nAbonos(db)}; vínculos=${vinculos}` };
  } finally { a.cerrar(); b.cerrar(); }
});

const fallidos = resultados.filter((r) => !r.ok);
writeFileSync(SALIDA, JSON.stringify({ casos: resultados.length, ok: resultados.length - fallidos.length, fallidos: fallidos.map((f) => f.id), resultados }, null, 2));
console.log(`\n${resultados.length - fallidos.length}/${resultados.length} carreras OK${fallidos.length ? " — FALLARON: " + fallidos.map((f) => f.id).join(", ") : ""}`);
process.exit(fallidos.length ? 1 : 0);
