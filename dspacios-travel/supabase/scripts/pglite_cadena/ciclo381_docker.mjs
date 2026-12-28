// 381 lifecycle on REAL PostgreSQL (Supabase image in Docker) with SYNTHETIC mixed-case history. Base = template of the real chain 1->378 WITHOUT 356/379, then 356 and 379 are applied (the state the
// owner's TEST database must have) and 380 (required guard), then `seed_381_sintetico.sql` fabricates history, then:
//   preflight -> full BEFORE snapshot of every inventoried table + frozen/ledger tables -> apply 381 -> postcheck -> full AFTER snapshot -> INDEPENDENT ORACLE (a JavaScript reimplementation of the rule and
//   of the exclusions, driven only by the BEFORE snapshot) must equal the AFTER snapshot row by row, column by column (so identifiers, e-mails, phones, amounts, relationships, catalogue titles, frozen rows
//   and free text are proven unchanged) -> repeat application (no-op) -> later-edit protection (rollback refuses edited cells, restores the rest exactly) -> re-apply -> lock-timeout abort (nothing changes)
//   -> access control (anon/authenticated/service_role) -> purge guards.
// Usage: node ciclo381_docker.mjs <repo app path> <container> <template> <out dir (outside Git)>       Exit code is non-zero when any control fails.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const repo = process.argv[2], CT = process.argv[3], PLANTILLA = process.argv[4], OUT = process.argv[5];
if (!repo || !CT || !PLANTILLA || !OUT) throw new Error("usage: ciclo381_docker.mjs <repo app path> <container> <template> <out dir>");
if (path.resolve(OUT).replace(/\\/g, "/").includes("/.worktrees/")) throw new Error("Evidence must live outside Git.");
fs.mkdirSync(OUT, { recursive: true });
const mig = path.join(repo, "supabase", "migrations"), scr = path.join(repo, "supabase", "scripts");
const leer = (p) => fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const F = (n) => fs.readdirSync(mig).find((f) => f.startsWith(`20260601000${n}_`));
const DB = "e381_" + Math.random().toString(16).slice(2, 8);
const PSQL = ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin"];
const psql = (base, entrada, extra = []) => execFileSync("docker", [...PSQL, "-d", base, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", ...extra], { input: entrada, encoding: "utf8", maxBuffer: 1 << 28 });
const psqlTry = (base, entrada, extra = []) => { try { return { ok: true, out: psql(base, entrada, extra) }; } catch (e) { return { ok: false, out: String(e.stderr || e.message) }; } };
const q = (sql) => JSON.parse(psql(DB, "select coalesce(json_agg(t), '[]'::json) from (" + sql.trim().replace(/(;\s*|--[^\n]*\n?\s*)+$/, "") + "\n) t").trim());
let total = 0, fallos = 0; const registro = [];
const reg = (ok, texto, dato) => { total++; if (!ok) fallos++; registro.push({ ok, texto, dato }); console.log(`${ok ? "OK   " : "FALLO"} ${texto}${!ok && dato !== undefined ? "  -> " + JSON.stringify(dato).slice(0, 400) : ""}`); };
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

psql("postgres", "select pg_terminate_backend(pid) from pg_stat_activity where datname = '" + PLANTILLA + "' and pid <> pg_backend_pid()");
psql("postgres", "create database " + DB + " template " + PLANTILLA);
console.log(`base: plantilla ${PLANTILLA} (cadena real 1-378 sin 356) -> copia desechable ${DB}`);
psql(DB, leer(path.join(mig, F(356))), ["-1"]); psql(DB, leer(path.join(mig, F(379))), ["-1"]); psql(DB, leer(path.join(mig, F(380))), ["-1"]);   // 380 = guard required by 381 and its rollback
psql(DB, leer(path.join(scr, "seed_381_sintetico.sql")));

// ── Inventario leído del propio archivo de la migración (una sola fuente de verdad) ────────────────────────────────────────────────────────────────────────────────────────────────
const textoMig = leer(path.join(mig, F(381)));
const bloque = textoMig.slice(textoMig.indexOf("-- BEGIN INVENTARIO 381"), textoMig.indexOf("-- END INVENTARIO 381"));
const INV = [...bloque.matchAll(/^\((\d+),'(\w+)','(\w+)',(null::text\[\]|'\{([^}]*)\}'::text\[\]),'(n|c)'/gm)].map((m) => ({ orden: +m[1], tabla: m[2], columna: m[3], ruta: m[5] ? m[5].split(",") : null, modo: m[6] }));
reg(INV.length === 56, `inventario leído de la migración: ${INV.length} celdas`);
const CONGELADAS = ["contrato_condiciones", "cotizacion_opciones", "cotizacion_versiones", "cuenta_cobro_aceptaciones", "p63_oferta", "p63_aceptacion", "comision_plan", "armado_paquetes", "contrato_obligaciones_previstas", "abonos_anulados", "asiento_lineas", "contabilidad_movimientos", "cotizacion_comparativa_solicitudes"];
const TABLAS = [...new Set([...INV.map((s) => s.tabla), ...CONGELADAS, "ventas", "aliados"])];
const PKS = Object.fromEntries(q(`select c.relname as tbl, array_agg(a.attname order by k.ord) as pk from pg_index i join pg_class c on c.oid = i.indrelid and c.relnamespace = 'public'::regnamespace cross join lateral unnest(i.indkey::smallint[]) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum where i.indisprimary group by c.relname`).map((r) => [r.tbl, r.pk]));
const VOLATILES = { "*": ["updated_at"], abonos: ["rev"] };
const snap = () => {
  const s = {};
  for (const t of TABLAS) {
    const filas = q(`select to_jsonb(x) as j from public.${t} x`).map((r) => r.j);
    s[t] = new Map(filas.map((f) => [PKS[t] ? JSON.stringify(PKS[t].map((c) => f[c])) : sha(JSON.stringify(f)), f]));  // tablas congeladas sin llave primaria: la clave es el contenido de la fila
  }
  return s;
};

// ── ORÁCULO independiente: regla y exclusiones reimplementadas en JS ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const mayus = (v, modo) => {
  if (v === null || v === undefined || typeof v !== "string") return v;
  const t = v.trim();
  if (t === "") return v;
  if (t.toLowerCase() === "sin especificar") return v;
  if (modo === "c" && (/@|:\/\//.test(v) || /^\s*www\./i.test(v) || (v.match(/\d/g) ?? []).length >= 7)) return v;
  return t.toLocaleUpperCase("es-CO");
};
const hojas = (j, ruta, pref = []) => {
  if (j === null || j === undefined) return [];
  if (ruta.length === 0) return typeof j === "string" ? [{ ruta: pref, valor: j }] : [];
  const [cab, ...resto] = ruta;
  if (cab === "*") return Array.isArray(j) ? j.flatMap((e, i) => hojas(e, resto, [...pref, String(i)])) : [];
  return typeof j === "object" && !Array.isArray(j) && cab in j ? hojas(j[cab], resto, [...pref, cab]) : [];
};
const poner = (j, ruta, v) => { const c = structuredClone(j); let o = c; for (let i = 0; i < ruta.length - 1; i++) o = o[ruta[i]]; o[ruta[ruta.length - 1]] = v; return c; };
function oraculo(antes, saltarAbonos = new Set()) {
  const firmados = new Set([...antes.cuenta_cobro_aceptaciones.values()].map((a) => a.snapshot.numeroContrato));
  const aliadosFirmantes = new Set([...antes.cuenta_cobro_aceptaciones.values()].map((a) => a.aliado_id));
  const clavesFirmadas = new Set([...antes.cuenta_cobro_aceptaciones.values()].map((a) => a.clave));
  const tenantsFirmados = new Set([...antes.ventas.values()].filter((v) => firmados.has(v.numero_contrato)).map((v) => v.tenant));
  const pendientes = new Set([...antes.ventas.values()].filter((v) => v.financiero_estado === "pendiente").map((v) => v.numero_contrato));
  const excluida = (t, columna, f) => {
    if (t === "ventas" && ["cliente", "agencia_nombre", "freelance_nombre"].includes(columna)) return firmados.has(f.numero_contrato);
    if (t === "aliados_b2b" && columna === "aliado") return clavesFirmadas.has("ab:" + f.id) || firmados.has(f.numero_contrato);
    if (t === "aliados" && columna === "nombre") return aliadosFirmantes.has(f.id);
    if (t === "agencias" && ["razon_social", "nombre_comercial"].includes(columna)) return tenantsFirmados.has(f.tenant);
    if (t === "cuentas_por_pagar" && columna === "proveedor") return f.aceptacion_63_id !== null;
    if (t === "facturacion" && columna === "cliente") return !!(f.numero_factura ?? "").trim() || !!(f.estado_dian ?? "").trim();
    if (t === "abonos" && pendientes.has(f.numero_contrato)) return true; // el disparador de la base los rechaza: quedan sin tocar
    return false;
  };
  const esperado = {}; const celdas = []; const omitidas = [];
  for (const t of TABLAS) {
    esperado[t] = new Map();
    for (const [k, f] of antes[t]) {
      let n = structuredClone(f); let cambio = false;
      for (const s of INV.filter((x) => x.tabla === t)) {
        if (s.ruta === null) {
          const nv = mayus(f[s.columna], s.modo);
          if (nv !== f[s.columna]) { if (excluida(t, s.columna, f)) { omitidas.push(`${t}.${s.columna}:${k}`); continue; } n[s.columna] = nv; cambio = true; celdas.push({ t, k, columna: s.columna, ruta: null, antes: f[s.columna], despues: nv }); }
        } else {
          for (const h of hojas(n[s.columna], s.ruta)) {
            const nv = mayus(h.valor, s.modo);
            if (nv !== h.valor) { n[s.columna] = poner(n[s.columna], h.ruta, nv); cambio = true; celdas.push({ t, k, columna: s.columna, ruta: h.ruta, antes: h.valor, despues: nv }); }
          }
        }
      }
      if (cambio && t === "abonos") n.rev = (f.rev ?? 0) + 1;
      esperado[t].set(k, n);
    }
  }
  return { esperado, celdas, omitidas };
}
function diff(a, b, ignorar = true) {
  const dif = [];
  for (const t of TABLAS) {
    const claves = new Set([...a[t].keys(), ...b[t].keys()]);
    for (const k of claves) {
      const x = a[t].get(k), y = b[t].get(k);
      if (!x || !y) { dif.push(`${t}:${k} ${x ? "falta después" : "nueva después"}`); continue; }
      for (const col of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (ignorar && ((VOLATILES["*"].includes(col)) || (VOLATILES[t] ?? []).includes(col))) continue;
        if (JSON.stringify(x[col]) !== JSON.stringify(y[col])) dif.push(`${t}:${k}.${col}`);
      }
    }
  }
  return dif;
}
const pv = (r) => Object.fromEntries(r.map((x) => [`${x.orden}`, x]));
const estado = (rows) => { const c = {}; for (const r of rows) c[r.veredicto] = (c[r.veredicto] ?? 0) + 1; return JSON.stringify(c); };

// ── 1) Preflight ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const preflightSql = leer(path.join(scr, "preflight_381_nombres_mayusculas_historico.sql"));
const pre = q(preflightSql);
fs.writeFileSync(path.join(OUT, "01_preflight.json"), JSON.stringify(pre, null, 1));
const preSolo = pre.filter((r) => r.orden !== 9999);
reg(pre.at(-1).veredicto === "APTO PARA APLICAR" && !pre.some((r) => r.veredicto === "BLOQUEA"), `preflight: ${pre.at(-1).veredicto} (${estado(pre)})`);
reg(pre.find((r) => r.orden === 19).observado === "1" && pre.find((r) => r.orden === 16).observado === "6", "preflight: 1 abono bloqueado por registro financiero pendiente y 6 celdas omitidas por límite (firma, oferta #63, factura) detectadas antes de aplicar");
reg(pre.filter((r) => r.seccion.startsWith("G.")).some((r) => r.observado !== "0"), "preflight: detecta el grupo de nombres que colisionarían al pasar a mayúsculas (aliados «Agencia Dup Ñ»/«AGENCIA DUP Ñ»)");
const celdasPrev = Number(pre.find((r) => r.orden === 14).observado);

const antes = snap();
fs.writeFileSync(path.join(OUT, "02_snapshot_antes.sha256"), sha(JSON.stringify(TABLAS.map((t) => [t, [...antes[t]]]))) + "\n");
const { esperado, celdas, omitidas } = oraculo(antes);
reg(celdas.length > 90, `oráculo: ${celdas.length} celdas a convertir y ${omitidas.length} omitidas por límite`);
const abonosBloqueados = omitidas.filter((o) => o.startsWith("abonos.")).length;
reg(celdasPrev === celdas.length + abonosBloqueados, `el preflight predice las celdas aplicables del oráculo (${celdasPrev} = ${celdas.length} + ${abonosBloqueados} celdas de abono que la regla de la base rechazará: el preflight las avisa en el control D)`, { celdasPrev, oraculo: celdas.length, abonosBloqueados });

// ── 2) Aplicar la 381 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const t0 = Date.now();
const ap = psqlTry(DB, textoMig);
const ms = Date.now() - t0;
reg(ap.ok, `381 aplicada en ${ms} ms (incluye el arranque de psql)`, ap.out.slice(0, 600));
fs.writeFileSync(path.join(OUT, "03_aplicar_381.log"), ap.out);
const despues = snap();
const dif = diff(esperado, despues);
reg(dif.length === 0, `ORÁCULO = REALIDAD: ninguna diferencia entre lo esperado y lo observado en ${TABLAS.length} tablas (${[...despues.ventas.values()].length} contratos, todas las columnas)`, dif.slice(0, 12));
const camb = diff(antes, despues);
const REGEX_NOMBRES = /\.(cliente|titular_nombre|asesor|asesor_firma_nombre|agencia|agencia_nombre|agencia_asesor|freelance_nombre|nombre|nombres|apellidos|recibido_por|proveedor|aliado|contacto|pasajero_nombres|pasajero_apellidos|inf_nombres|inf_apellidos|responsable_menor|razon_social|nombre_comercial|representante_legal|remitente_nombre|payload|detalle|pasajeros|contenido|rev)$/;
const malos = camb.filter((x) => !REGEX_NOMBRES.test(x));
reg(camb.length > 0 && malos.length === 0, `solo cambiaron columnas de nombre (${camb.length} diferencias; ninguna en identificadores, correos, teléfonos, importes, relaciones ni tablas congeladas)`, malos.slice(0, 10));
reg(CONGELADAS.every((t) => JSON.stringify([...antes[t]]) === JSON.stringify([...despues[t]])), "tablas congeladas y libros idénticos antes y después (contrato_condiciones, opciones, versiones, aceptaciones firmadas, ofertas #63, planes, paquetes, libros)");
const v1 = despues.ventas.get(JSON.stringify(["DTM-9001"])), v3 = despues.ventas.get(JSON.stringify(["DTM-9003"]));
reg(v1.cliente === "ANA-MARÍA MUÑOZ D'ÁVILA" && v1.cliente_email === "Ana.Maria@Example.test" && v1.cliente_telefono === "3001234567" && v1.cliente_documento === "1005001462" && v1.titular_documento === "1005001462" && Number(v1.precio_venta) === 2500000 && v1.hotel === "Hotel Sol Cartagena" && v1.observaciones === "Observación libre con Nombre Propio",
  "ejemplo: DTM-9001 cliente en mayúsculas con tildes/Ñ/apóstrofo; correo, teléfono, documento, precio, hotel de catálogo y observaciones intactos");
reg(v3.cliente === "Pedro Gómez (contrato con cuenta de cobro firmada)" && v3.freelance_nombre === "José Núñez-Peña" && v3.asesor === "ASESOR INTERNO ÑANDÚ", "ejemplo: DTM-9003 con cuenta de cobro firmada conserva cliente y freelance tal cual (se omiten), pero su asesor sí se convierte");
const om = q("select tabla, columna, motivo, count(*)::int n from p381_priv.omitido group by 1, 2, 3 order by 1, 2, 3");
reg(om.some((o) => o.motivo === "cuenta_cobro_firmada") && om.some((o) => o.motivo === "oferta_63_aceptada") && om.some((o) => o.motivo === "factura_emitida") && om.some((o) => o.motivo === "error_regla_base" && o.tabla === "abonos"), "p381_priv.omitido registra firma, oferta #63, factura emitida y el abono rechazado por la regla de la base", om);
const idr = despues.contrato_pasajeros ? [...despues.contrato_pasajeros.values()].find((p) => p.numero_contrato === "DTM-9004") : null;
reg(idr && idr.nombre === "PASAJERO REUSO Ñ", "contrato de número reutilizado: sus pasajeros SÍ se convirtieron (la migración declaró su identidad ante la guarda)", idr?.nombre);
const prov = q("select tgenabled from pg_trigger where tgname = 'trg_p63_costos_proveedores'");
reg(prov[0].tgenabled === "O" && JSON.stringify([...antes.armado_paquetes]) === JSON.stringify([...despues.armado_paquetes]), "trg_p63_costos_proveedores quedó activo y p63_rev_costos no se movió");
const filasAud = q("select count(*)::int n from public.auditoria where creado_en >= now() - interval '10 minutes' and tabla = 'ventas'")[0].n;
const ventasCambiadas = new Set(celdas.filter((c) => c.t === "ventas").map((c) => c.k)).size;
reg(filasAud === ventasCambiadas, `auditoría: una fila por fila cambiada (ventas: ${filasAud} = ${ventasCambiadas})`, { filasAud, ventasCambiadas });
const cotAntes = antes.cotizaciones, cotDesp = despues.cotizaciones;
const c1a = [...cotAntes.values()].find((c) => c.estado === "abierta" && c.modo === "simple"), c1d = cotDesp.get(JSON.stringify([c1a.id]));
reg(c1d.economico_rev === c1a.economico_rev && c1d.asesor === c1a.asesor && JSON.stringify(c1d.payload.b2bAsistido) === JSON.stringify(c1a.payload.b2bAsistido) && JSON.stringify(c1d.payload.manuales) === JSON.stringify(c1a.payload.manuales) && c1d.payload.agenciaNombre === c1a.payload.agenciaNombre,
  "cotización: economico_rev, asesor, b2bAsistido, manuales y agencia/freelance dentro del payload NO cambian (límites de revisión económica / congelado)");
reg(c1d.cliente === "ANA-MARÍA MUÑOZ D'ÁVILA" && c1d.payload.cliente.nombres === "ANA-MARÍA" && c1d.payload.cliente.apellidos === "MUÑOZ D'ÁVILA" && c1d.detalle.venta.cliente === "ANA-MARÍA MUÑOZ D'ÁVILA" && c1d.payload.cliente.email === "Ana.Maria@Example.test" && c1d.payload.cliente.numeroDoc === "1005001462",
  "cotización: cliente (fila, payload.cliente, detalle.venta.cliente) en mayúsculas; correo y documento del payload intactos");
const v = [...despues.vouchers.values()][0];
reg(v.contenido.titular === "ANA-MARÍA MUÑOZ D'ÁVILA" && v.contenido.vendedor === "ASESOR INTERNO ÑANDÚ" && v.contenido.contactoEmpresa === "Angie Mendoza · Cels 320-500.88.48" && v.contenido.hotel === "Hotel Sol Cartagena" && v.contenido.infoImportante.includes("Nombre Propio"),
  "voucher: titular/vendedor/elaborado/proveedor en mayúsculas; contacto de empresa, hotel y texto libre intactos");
const ret = [...despues.crm_email_config.values()][0];
reg(ret.remitente_nombre === "D'SPACIOS TRAVEL · EQUIPO ÑANDÚ" && ret.remitente_email === "Ventas@DspaciosTravel.com" && ret.responder_a === "Reply.To@Example.test" && ret.api_key === "re_AbC123_xYz" && ret.firma_html.includes("https://Ejemplo.test/Contacto"), "remitente del correo en mayúsculas; correo, reply-to, API key y firma HTML intactos");

// ── 3) Postcheck ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const post = q(leer(path.join(scr, "postcheck_381_nombres_mayusculas_historico.sql")));
fs.writeFileSync(path.join(OUT, "04_postcheck.json"), JSON.stringify(post, null, 1));
reg(!post.some((r) => r.veredicto === "FALLA") && ["OK", "OK CON REVISIONES"].includes(post.at(-1).veredicto), `postcheck: ${post.at(-1).veredicto} (${estado(post)})`, post.filter((r) => r.veredicto === "FALLA"));
reg(post.find((r) => r.orden === 11).observado === "6" && post.find((r) => r.orden === 12).observado === "1" && post.find((r) => r.orden === 10).observado === "0", "postcheck: 0 celdas pendientes sin motivo; 6 omitidas por límite; 1 fila rechazada por regla de la base");
reg(Number(post.find((r) => r.orden === 20).observado) === celdas.length, `postcheck: celdas respaldadas (${post.find((r) => r.orden === 20).observado}) = celdas que el oráculo esperaba (${celdas.length})`);

// ── 4) Repetir la aplicación (segura, sin efecto) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const resp1 = q("select count(*)::int n from p381_priv.respaldo")[0].n;
const ap2 = psqlTry(DB, textoMig);
const despues2 = snap();
reg(ap2.ok && q("select count(*)::int n from p381_priv.respaldo")[0].n === resp1 && diff(despues, despues2).length === 0, "segunda aplicación: 0 celdas nuevas respaldadas y 0 diferencias (repetible)");

// ── 5) Protección contra ediciones posteriores + rollback exacto ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
psql(DB, `set session_replication_role = replica;
  update public.ventas set cliente = 'Ana Editada Posterior' where numero_contrato = 'DTM-9001';
  update public.crm_contactos set nombre = 'contacto editado por una persona' where documento = '77100';
  update public.cotizaciones set payload = jsonb_set(payload, '{cliente,nombres}', '"Editada Json"') where estado = 'abierta' and modo = 'simple';
  set session_replication_role = origin;`);
const editado = snap();
const rb = psqlTry(DB, leer(path.join(scr, "rollback_381_nombres_mayusculas_historico.sql")));
fs.writeFileSync(path.join(OUT, "05_rollback.log"), rb.out);
reg(rb.ok, "rollback ejecutado", rb.out.slice(0, 500));
const trasRb = snap();
const edit = [["ventas", ["DTM-9001"], "cliente", "Ana Editada Posterior"], ["crm_contactos", null, "nombre", "contacto editado por una persona"]];
const v1r = trasRb.ventas.get(JSON.stringify(["DTM-9001"]));
const cm = [...trasRb.crm_contactos.values()].find((c) => c.documento === "77100");
const cq = trasRb.cotizaciones.get(JSON.stringify([c1a.id]));
reg(v1r.cliente === "Ana Editada Posterior" && cm.nombre === "contacto editado por una persona" && cq.payload.cliente.nombres === "Editada Json", "rollback: las 3 celdas EDITADAS después (texto, otra tabla y ruta JSON) NO se pisaron");
const rech = q("select tabla, columna, rollback_estado from p381_priv.respaldo where rollback_estado = 'rechazado_editado_despues' order by 1, 2");
reg(rech.length === 3, "rollback: exactamente 3 celdas marcadas «rechazado_editado_despues»", rech);
// Todo lo demás vuelve EXACTAMENTE a su valor original: comparar contra el snapshot ANTES, salvo las 3 celdas editadas y abonos.rev
const exceptuar = (d) => d.filter((x) => !["ventas:[\"DTM-9001\"].cliente", `cotizaciones:[${c1a.id}].payload`].includes(x) && x !== `crm_contactos:[${cm.id}].nombre` && !x.endsWith(".rev"));
const dRb = exceptuar(diff(antes, trasRb));
reg(dRb.length === 0, "rollback: todas las demás celdas volvieron EXACTAMENTE a su valor original (comparación fila a fila con el snapshot de antes)", dRb.slice(0, 10));
reg(q("select count(*)::int n from p381_priv.respaldo where restaurado_en is not null")[0].n === celdas.length - 3, `rollback: ${celdas.length - 3} celdas restauradas (= celdas respaldadas − 3 editadas)`);
reg(CONGELADAS.every((t) => JSON.stringify([...antes[t]]) === JSON.stringify([...trasRb[t]])), "rollback: tablas congeladas y libros idénticos");

// ── 6) Reaplicar tras el rollback ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const ap3 = psqlTry(DB, textoMig);
const tras3 = snap();
reg(ap3.ok, "reaplicación tras el rollback");
const { esperado: esp3 } = oraculo(trasRb);
reg(diff(esp3, tras3).length === 0, "reaplicación: el oráculo (sobre el estado tras el rollback, con las 3 ediciones) coincide con la realidad");
const post2 = q(leer(path.join(scr, "postcheck_381_nombres_mayusculas_historico.sql")));
reg(!post2.some((r) => r.veredicto === "FALLA"), `postcheck tras reaplicar: ${post2.at(-1).veredicto}`, post2.filter((r) => r.veredicto === "FALLA"));
reg(tras3.ventas.get(JSON.stringify(["DTM-9001"])).cliente === "ANA EDITADA POSTERIOR", "reaplicación: la celda editada (mixta) se convierte y se respalda con su valor editado");

// ── 7) Candado: una escritura abierta hace abortar la migración sin cambiar nada ───────────────────────────────────────────────────────────────────────────────────────────────────
psql(DB, "update public.ventas set cliente = 'Mixto Nuevo Para Candado' where numero_contrato = 'DTM-9002'", ["-1"].slice(0, 0));
const respAntes = q("select count(*)::int n from p381_priv.respaldo")[0].n;
const bloqueo = spawn("docker", [...PSQL, "-d", DB, "-X", "-q", "-c", "begin; update public.ventas set observaciones = observaciones where numero_contrato = 'DTM-9002'; select pg_sleep(24); commit;"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const t1 = Date.now();
const lk = psqlTry(DB, textoMig);
const espera = Date.now() - t1;
await new Promise((r) => bloqueo.on("close", r));
reg(!lk.ok && /lock timeout|lock_not_available|could not obtain lock/i.test(lk.out), `con una escritura abierta la 381 aborta por lock_timeout tras ~${Math.round(espera / 1000)} s (15 s esperados)`, lk.out.slice(0, 300));
reg(q("select count(*)::int n from p381_priv.respaldo")[0].n === respAntes && q("select cliente from public.ventas where numero_contrato = 'DTM-9002'")[0].cliente === "Mixto Nuevo Para Candado", "tras abortar por candado no cambió nada (ni datos ni respaldo)");
const ap4 = psqlTry(DB, textoMig);
reg(ap4.ok && q("select cliente from public.ventas where numero_contrato = 'DTM-9002'")[0].cliente === "MIXTO NUEVO PARA CANDADO", "liberado el candado, reintentar aplica normalmente");

// ── 8) Control de acceso al respaldo ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
for (const rol of ["anon", "authenticated", "service_role"]) {
  const r1 = psqlTry(DB, `set role ${rol}; select count(*) from p381_priv.respaldo;`);
  const r2 = psqlTry(DB, `set role ${rol}; select p381_priv.aplicar();`);
  reg(!r1.ok && /permission denied/i.test(r1.out) && !r2.ok && /permission denied/i.test(r2.out), `${rol}: sin acceso al respaldo ni a las funciones (permission denied)`);
}
const rls = q("select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'p381_priv'::regnamespace and relkind = 'r' order by 1");
reg(rls.length === 3 && rls.every((r) => r.relrowsecurity && r.relforcerowsecurity), "RLS activa y forzada en las 3 tablas del esquema privado", rls);

// ── 9) Purga: salvaguardas ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const pg = leer(path.join(scr, "purge_respaldo_381_nombres_mayusculas_historico.sql"));
const p0 = psqlTry(DB, pg);
reg(!p0.ok && /confirmo_purga/.test(p0.out), "purga sin confirmación: aborta");
const p1 = psqlTry(DB, pg.replace("-- set local p381.confirmo_purga = 'SI';", "set local p381.confirmo_purga = 'SI';"));
reg(!p1.ok && /acepto_perder_rollback/.test(p1.out) && q("select to_regclass('p381_priv.respaldo') is not null as e")[0].e, "purga con respaldo vigente y sin aceptar perder el rollback: aborta y conserva el respaldo");
const p2 = psqlTry(DB, pg.replace("-- set local p381.confirmo_purga = 'SI';", "set local p381.confirmo_purga = 'SI';").replace("-- set local p381.acepto_perder_rollback = 'SI';", "set local p381.acepto_perder_rollback = 'SI';"));
reg(p2.ok && q("select to_regnamespace('p381_priv') is null as e")[0].e && JSON.stringify([...snap().ventas]) === JSON.stringify([...tras3.ventas].map(([k, f]) => [k, k === JSON.stringify(["DTM-9002"]) ? { ...f, cliente: "MIXTO NUEVO PARA CANDADO" } : f])), "purga confirmada: el esquema p381_priv desaparece y los datos de negocio quedan como estaban");

fs.writeFileSync(path.join(OUT, "99_resultado_ciclo381.json"), JSON.stringify({ base: DB, total, fallos, ms_aplicacion: ms, registro }, null, 1));
console.log(`\n${total - fallos}/${total} controles OK`);
psql("postgres", "drop database if exists " + DB + " with (force)");
process.exit(fallos ? 1 : 0);
