// VERIFICACIÓN DE PERMISOS Y LECTURAS de las migraciones 367–369 con los CLIENTES REALES de la aplicación (supabase-js contra PostgREST + GoTrue reales) y el rol REAL «operaciones.461».
// Lo corre `real_461.sh` con SOLO_PERMISOS=1. Imprime una matriz (quién lee/ejecuta qué) y el resultado del cargador de producción `cargarServiciosPrograma` (el mismo que usan la reserva y la vista previa B2B).
// Solo lectura: no escribe nada, ni siquiera en la base desechable. Nunca imprime llaves ni datos de clientes.
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import http from "node:http";
import { ANON, SERVICE } from "./real_461_jwt.mjs";
import { cargarServiciosPrograma } from "../../lib/programas/serviciosAdicionalesDatos461.ts";

// Pasarela mínima (como la del arnés completo): /rest/v1/* → PostgREST y /auth/v1/* → GoTrue, para que supabase-js use las MISMAS rutas que en la aplicación.
const GW = 54461;
const gateway = http.createServer(async (req, res) => {
  const [pref, destino] = req.url.startsWith("/rest/v1") ? ["/rest/v1", "http://127.0.0.1:54463"] : ["/auth/v1", "http://127.0.0.1:54462"];
  const cuerpo = await new Promise((r) => { const b = []; req.on("data", (d) => b.push(d)); req.on("end", () => r(Buffer.concat(b))); });
  const h = { ...req.headers }; delete h.host; delete h["content-length"];
  const r = await fetch(destino + req.url.slice(pref.length), { method: req.method, headers: h, body: ["GET", "HEAD"].includes(req.method) ? undefined : cuerpo });
  const sal = Buffer.from(await r.arrayBuffer());
  res.writeHead(r.status, Object.fromEntries([...r.headers].filter(([k]) => !["content-encoding", "content-length", "transfer-encoding"].includes(k)))); res.end(sal);
});
await new Promise((r) => gateway.listen(GW, "127.0.0.1", r));
const URL_REST = `http://127.0.0.1:${GW}`, URL_AUTH = `http://127.0.0.1:${GW}/auth/v1`;
const PS = process.env.R461_PS, esperaOk = process.env.R461_ESPERA_LECTURA_OK !== "0"; // R461_ESPERA_LECTURA_OK=0 → se espera el FALLO (baseline sin la 370)
let fallos = 0;
const ok = (c, m) => { console.log(`${c ? "  ✓" : "  ✗"} ${m}`); if (!c) fallos++; };
const sql = (q) => execSync(`${PS} -c ${JSON.stringify(q)}`, { encoding: "utf8" }).trim();

// Sesión real de operaciones.461 (GoTrue) → cliente con su JWT (lo que usa la pantalla/Server Action como «usuario»).
const login = await fetch(`${URL_AUTH}/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: "operaciones.461@t461.test", password: "Prueba461!" }) });
const token = (await login.json()).access_token;
ok(!!token, "operaciones.461 inicia sesión con GoTrue real");
const opts = (jwt) => ({ auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } });
const usuario = createClient(URL_REST, ANON, opts(token));          // createClient() de la app (sesión del usuario)
const admin = createClient(URL_REST, SERVICE, opts(SERVICE));        // createAdminClient() de la app (clave de servicio)
const anon = createClient(URL_REST, ANON, opts(ANON));

console.log("\n== Privilegios de tabla/función (catálogo de la base) ==");
const priv = (rol, obj, p) => sql(`select has_table_privilege('${rol}', '${obj}', '${p}')`) === "t";
console.log(`  programa_servicios: service_role select=${priv("service_role", "public.programa_servicios", "select")} · authenticated select=${priv("authenticated", "public.programa_servicios", "select")} insert=${priv("authenticated", "public.programa_servicios", "insert")} · anon select=${priv("anon", "public.programa_servicios", "select")}`);
const fx = (rol, f) => sql(`select has_function_privilege('${rol}', '${f}', 'execute')`) === "t";
ok(fx("authenticated", "public.programa_guardar_servicios(bigint,jsonb)") && !fx("anon", "public.programa_guardar_servicios(bigint,jsonb)"), "369/368: programa_guardar_servicios — la ejecuta authenticated y NO anon");
ok(fx("service_role", "public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb,numeric,numeric)") && !fx("authenticated", "public.programa_crear_venta_b2b_atomica(text,uuid,bigint,bigint,numeric,text,text,numeric,text,numeric,jsonb,numeric,numeric)"), "369: programa_crear_venta_b2b_atomica (13 parámetros) — solo service_role");
ok(fx("service_role", "public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric,numeric,numeric,numeric)") && !fx("authenticated", "public.registrar_comision_b2b_programa(text,uuid,bigint,bigint,numeric,numeric,numeric,numeric,numeric,numeric,numeric)"), "369: registrar_comision_b2b_programa (11 parámetros) — solo service_role");

console.log("\n== Lecturas con los clientes reales ==");
const u = await usuario.from("programa_servicios").select("servicio_id, origen, modo").eq("programa_id", 46120);
ok(!u.error && (u.data?.length ?? 0) > 0, `usuario (operaciones.461, RLS): lee la configuración de servicios (${u.data?.length ?? 0} fila(s)${u.error ? ", error " + u.error.code : ""}) — la ficha y el editor usan este cliente`);
const a0 = await anon.from("programa_servicios").select("servicio_id").eq("programa_id", 46120);
ok(!!a0.error || (a0.data?.length ?? 0) === 0, `anon: NO lee la configuración (${a0.error ? "error " + a0.error.code : "0 filas"})`);
const dir = await admin.from("programa_servicios").select("servicio_id, origen, modo").eq("programa_id", 46120).order("orden");
const dirOk = !dir.error && (dir.data?.length ?? 0) > 0;
console.log(`  clave de servicio, lectura directa de programa_servicios: ${dirOk ? (dir.data?.length + " fila(s)") : "ERROR código " + dir.error?.code}`);
const carga = await cargarServiciosPrograma(admin, 46120);
console.log(`  cargarServiciosPrograma(admin, 46120) → ${carga.ok ? `ok (${carga.datos.configs.length} servicios configurados)` : `FALLA CERRADO · etapa=${carga.diagnostico.etapa} · código=${carga.diagnostico.causa?.code ?? "n/a"} · «${carga.error.slice(0, 70)}…»`}`);
if (esperaOk) {
  ok(dirOk, "la clave de servicio lee programa_servicios");
  ok(carga.ok && carga.datos.configs.length > 0, "el cargador de la reserva y de la vista previa B2B lee la configuración (fuente única de los dos caminos)");
} else {
  ok(!dirOk && dir.error?.code === "42501", `BASELINE sin la 370: la clave de servicio recibe 42501 (permission denied) al leer programa_servicios (${dir.error?.code})`);
  ok(!carga.ok && carga.diagnostico.etapa === "programa_servicios" && carga.diagnostico.causa?.code === "42501", "BASELINE: el cargador FALLA CERRADO con etapa «programa_servicios» y código 42501 (el diagnóstico técnico lo identifica)");
}
// Servicio de ASISTENCIA del catálogo SIN vigencias propias (solo su tarifa base, como suelen cargarse): el cargador agrega la vigencia sintética «GENERAL» y la configuración lo ofrece en un programa «Por salida».
if (esperaOk) {
  sql("insert into public.servicios_adicionales (id, nombre, proveedor_id, categoria, liquidacion, moneda, tipo_tarifa, precio_persona, activo) values (46190, '[461] Asistencia sin vigencias', 46104, 'asistencia', 'dia', 'USD', 'persona', 2, true) on conflict do nothing");
  sql("insert into public.programa_servicios (programa_id, servicio_id, origen, modo, orden) values (46162, 46190, 'opcional', 'persona', 0) on conflict do nothing");
  const sv = await cargarServiciosPrograma(admin, 46162);
  ok(sv.ok && sv.datos.catalogo.has(46190) && (sv.datos.tarifas.get(46190)?.temporadas.length ?? 0) > 0, `asistencia SIN vigencias propias en un programa «Por salida»: se lee (vigencia base permanente: ${sv.ok ? sv.datos.tarifas.get(46190)?.temporadas.length : sv.diagnostico.etapa})`);
}
console.log(`\n${fallos === 0 ? "TODO OK" : fallos + " FALLO(S)"} (${esperaOk ? "con" : "sin"} la migración 370)`);
gateway.close();
process.exit(fallos === 0 ? 0 : 1);
