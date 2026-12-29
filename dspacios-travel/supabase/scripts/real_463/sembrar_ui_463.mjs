// PR #463 — SYNTHETIC users and contracts for the LOCAL real stack (GoTrue via gateway + public tables). Never run against a real project.
// Usage: node sembrar_ui_463.mjs <cfg dir> <pg container> <db>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const [cfgDir, CT, DB] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8"));
const GW = `http://127.0.0.1:${cfg.puertos.gateway}`;
if (!/^http:\/\/127\.0\.0\.1:/.test(GW)) throw new Error("Only loopback");
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const CLAVE = "Local-463-prueba!";
const USUARIOS = [
  { email: "gerencia463@example.test", nombre: "Gerencia Local 463", rol: "gerencia", aliado: null },
  { email: "agencia463@example.test", nombre: "Viajes Prueba 463 S.A.S.", rol: "agencia", aliado: 9601 },
];
sql(`insert into public.aliados (id, nombre, nit, tipo, tipo_documento, activo) values (9601, 'Viajes Prueba 463 S.A.S.', '900463601-1', 'agencia', 'NIT', true) on conflict (id) do nothing`);
sql("update public.agencias set rnt = '000463' where tenant = 'mayorista' and coalesce(rnt, '') = ''");
const ids = {};
for (const u of USUARIOS) {
  const r = await fetch(`${GW}/auth/v1/admin/users`, { method: "POST", headers: { "content-type": "application/json", apikey: cfg.serviceKey, authorization: `Bearer ${cfg.serviceKey}` }, body: JSON.stringify({ email: u.email, password: CLAVE, email_confirm: true }) });
  const j = await r.json();
  if (!r.ok && !/already|exists/i.test(JSON.stringify(j))) throw new Error(`${u.email}: ${JSON.stringify(j)}`);
  const id = j.id ?? sql(`select id from auth.users where email = '${u.email}'`);
  ids[u.email] = id;
  // GoTrue's admin API leaves the `usuarios` row INACTIVE (trigger): force activo = true.
  sql(`insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values ('${id}', '${u.email}', '${u.nombre.replace(/'/g, "''")}', '${u.rol}', true, 'mayorista', ${u.aliado ?? "null"})
       on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol, activo = true, tenant = 'mayorista', aliado_id = excluded.aliado_id`);
}
const contrato = (n, cliente) => `('${n}', '${cliente}', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 2000000, 'COP', 9601, 'Viajes Prueba 463 S.A.S.', null, 'agencia', 'Gerencia Local 463')`;
sql(`insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, freelance_nombre, tipo_asesor, asesor) values
  ${contrato("DTM-9601", "CLIENTE PRUEBA UNO")}, ${contrato("DTM-9602", "CLIENTE PRUEBA DOS")} on conflict (numero_contrato) do nothing;
  insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) select 'DTM-9601', 100000, 'Transferencia', 'mayorista' where not exists (select 1 from public.abonos where numero_contrato = 'DTM-9601');
  insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) select 'DTM-9602', 100000, 'Transferencia', 'mayorista' where not exists (select 1 from public.abonos where numero_contrato = 'DTM-9602');
  insert into public.formas_pago (nombre, activo, orden) select 'Transferencia', true, 1 where not exists (select 1 from public.formas_pago where nombre = 'Transferencia');`);
fs.writeFileSync(`${cfgDir}/usuarios.json`, JSON.stringify({ clave: CLAVE, ids }, null, 2));
console.log("synthetic users:", Object.keys(ids).join(", "));
