// PR #463 · 385 — SEMBRADO SINTÉTICO adicional para el recorrido de la campana (se corre DESPUÉS de sembrar_ui_463.mjs): un segundo aliado de OTRA ficha y tres contratos.
// Uso: node sembrar_campana_463.mjs <cfg dir> <pg container> <db>   (solo pila local; nunca contra un proyecto real)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const [cfgDir, CT, DB] = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(`${cfgDir}/config.json`, "utf8"));
const GW = `http://127.0.0.1:${cfg.puertos.gateway}`;
if (!/^http:\/\/127\.0\.0\.1:/.test(GW)) throw new Error("Solo loopback");
const sql = (q) => execFileSync("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", CT, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", DB, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const prev = JSON.parse(fs.readFileSync(`${cfgDir}/usuarios.json`, "utf8")); const CLAVE = prev.clave;
const U = { email: "otra463@example.test", nombre: "Otra Agencia 463 S.A.S.", aliado: 9602 };
sql(`insert into public.aliados (id, nombre, nit, tipo, tipo_documento, activo) values (9602, '${U.nombre}', '900463602-1', 'agencia', 'NIT', true) on conflict (id) do nothing`);
const r = await fetch(`${GW}/auth/v1/admin/users`, { method: "POST", headers: { "content-type": "application/json", apikey: cfg.serviceKey, authorization: `Bearer ${cfg.serviceKey}` }, body: JSON.stringify({ email: U.email, password: CLAVE, email_confirm: true }) });
const j = await r.json(); if (!r.ok && !/already|exists/i.test(JSON.stringify(j))) throw new Error(JSON.stringify(j));
const id = j.id ?? sql(`select id from auth.users where email = '${U.email}'`);
sql(`insert into public.usuarios (id, email, nombre, rol, activo, tenant, aliado_id) values ('${id}', '${U.email}', '${U.nombre}', 'agencia', true, 'mayorista', ${U.aliado})
     on conflict (id) do update set nombre = excluded.nombre, rol = 'agencia', activo = true, tenant = 'mayorista', aliado_id = excluded.aliado_id`);
const c = (n, cl, al, nom) => `('${n}', '${cl}', 'mayorista', 'CARTAGENA', current_date + 30, 'confirmado', 2000000, 'COP', ${al}, '${nom}', null, 'agencia', 'Gerencia Local 463')`;
sql(`insert into public.ventas (numero_contrato, cliente, tenant, destino, fecha_salida, estado, precio_venta, moneda, aliado_id, agencia_nombre, freelance_nombre, tipo_asesor, asesor) values
  ${c("DTM-9611", "CLIENTE CAMPANA UNO", 9601, "Viajes Prueba 463 S.A.S.")}, ${c("DTM-9613", "CLIENTE CAMPANA TRES", 9601, "Viajes Prueba 463 S.A.S.")}, ${c("DTM-9612", "CLIENTE CAMPANA DOS", 9602, U.nombre)} on conflict (numero_contrato) do nothing;
  insert into public.abonos (numero_contrato, valor_abono, forma_pago, tenant) select n, 100000, 'Transferencia', 'mayorista' from (values ('DTM-9611'), ('DTM-9612'), ('DTM-9613')) t(n) where not exists (select 1 from public.abonos a where a.numero_contrato = t.n);`);
fs.writeFileSync(`${cfgDir}/usuarios.json`, JSON.stringify({ ...prev, ids: { ...prev.ids, [U.email]: id } }, null, 2));
console.log("sembrado campana: otra463@example.test (ficha 9602), contratos DTM-9611/9613 (ficha 9601) y DTM-9612 (ficha 9602)");
