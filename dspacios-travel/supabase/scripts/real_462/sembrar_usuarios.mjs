// PR #462 R2 — synthetic users for the LOCAL real stack (GoTrue via gateway + public.usuarios). Never run against a real project.
// Usage: node sembrar_usuarios.mjs <cfg dir> <pg container> <db>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const [cfgDir, CT, DB] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8"));
const GW = `http://127.0.0.1:${cfg.puertos.gateway}`;
if (!/^http:\/\/127\.0\.0\.1:/.test(GW)) throw new Error("Only loopback");
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" });
const CLAVE = "Local-462-prueba!";
const USUARIOS = [
  { email: "interno462@example.test", nombre: "Asesor Interno 462", rol: "superadmin", aliado: null },
  { email: "agencia462@example.test", nombre: "Viajes d'Ávila S.A.S.", rol: "agencia", aliado: 501 },
  { email: "freelance462@example.test", nombre: "José Núñez-Peña", rol: "freelance", aliado: 502 },
];
sql(`insert into public.aliados (id, nombre, nit, tipo, tipo_documento, activo) values (501, 'Viajes d''Ávila S.A.S.', '900123456-7', 'agencia', 'NIT', true), (502, 'José Núñez-Peña', '1001234567', 'freelance', 'CC', true) on conflict (id) do update set nombre = excluded.nombre, activo = true`);
// Synthetic RNT for the LOCAL database only: the real value is owner data and the document refuses to print without one.
sql("update public.agencias set rnt = '000462' where tenant = 'mayorista' and coalesce(rnt, '') = ''");
const ids = {};
for (const u of USUARIOS) {
  const r = await fetch(`${GW}/auth/v1/admin/users`, { method: "POST", headers: { "content-type": "application/json", apikey: cfg.serviceKey, authorization: `Bearer ${cfg.serviceKey}` }, body: JSON.stringify({ email: u.email, password: CLAVE, email_confirm: true, user_metadata: { nombre: u.nombre } }) });
  const j = await r.json();
  if (!r.ok && !/already|exists/i.test(JSON.stringify(j))) throw new Error(`${u.email}: ${JSON.stringify(j)}`);
  const id = j.id ?? sql(`select id from auth.users where email = '${u.email}'`).trim();
  ids[u.email] = id;
  sql(`insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values ('${id}', '${u.email}', '${u.nombre.replace(/'/g, "''")}', '${u.rol}', true, 'mayorista', ${u.aliado ?? "null"}) on conflict (id) do update set nombre = excluded.nombre, rol = excluded.rol, activo = true, aliado_id = excluded.aliado_id`);
}
fs.writeFileSync(`${cfgDir}/usuarios.json`, JSON.stringify({ clave: CLAVE, ids }, null, 2));
console.log("usuarios sintéticos:", Object.keys(ids).join(", "));
