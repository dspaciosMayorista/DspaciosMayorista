// 385 — guardas estáticas del aviso de campana por soporte rechazado (la conducta real está en soportesRechazoCampana385.pg.ts y en el recorrido del navegador).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { textoAviso, tituloPestana } from "../lib/avisos/presentacion.ts";

const leer = (r: string) => readFileSync(new URL(`../${r}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const sinComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const M385 = leer("supabase/migrations/20260601000385_soporte_rechazado_campana_aliado.sql");
const M354 = leer("supabase/migrations/20260601000354_soportes_eliminar_aceptar.sql");

describe("385 · presentación", () => {
  test("el texto de la campana nombra el contrato y dice qué hacer, sin motivo, archivo ni datos del cliente", () => {
    const t = textoAviso("soporte_pago_rechazado", "DTM-9301");
    assert.match(t, /Rechazaron tu soporte de pago del contrato DTM-9301/);
    assert.match(t, /motivo/);
    assert.equal(textoAviso("soporte_pago_nuevo", "DTM-1"), "Nuevo soporte de pago en el contrato DTM-1", "los demás textos no cambian");
    assert.equal(tituloPestana("Portal", 2), "(2) Portal");
  });
  test("el enlace del aliado cae en la tarjeta de su contrato dentro de «Soportes de pago»; no se agrega ningún sondeo nuevo", () => {
    const a = leer("lib/avisos/actions.ts");
    assert.match(a, /externo && tipo === "soporte_pago_rechazado" \? `\/portal\/b2b\/cartera\?vista=soportes#contrato-\$\{encodeURIComponent\(numero\)\}`/);
    assert.match(leer("components/portal/SoportesPago.tsx"), /<article id=\{`contrato-\$\{c\.numero\}`\}/);
    assert.match(leer("lib/avisos/presentacion.ts"), /INTERVALO_SONDEO_MS = 30_000;/, "el intervalo de sondeo sigue siendo el de siempre");
  });
});

describe("385 · migración", () => {
  const sql = sinComentarios(M385);
  test("es la ÚNICA 385, aditiva: no reutiliza números aplicados en TEST (383/384) ni edita migraciones anteriores", () => {
    const todas = readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort();
    assert.equal(todas.filter((f) => f.startsWith("20260601000385_")).length, 1);
    assert.equal(todas.filter((f) => /^2026060100038[34]_/.test(f)).length, 0, "383/384 siguen fuera de este PR");
  });
  test("el CHECK se reconstruye como UNIÓN desde la definición vigente (nunca una lista fija) en un solo bloque con la tabla bloqueada", () => {
    assert.match(sql, /lock table public\.avisos in access exclusive mode/);
    assert.match(sql, /pg_get_constraintdef\(oid\)/);
    assert.match(sql, /v_final := v_actual \|\| c_aplicacion \|\| coalesce\(\(select array_agg\(distinct tipo\) from public\.avisos\), '\{\}'\)/);
    assert.doesNotMatch(sql, /check \(tipo in \(/i, "no hay lista fija que encoja el CHECK");
  });
  test("los destinatarios son los del correo de rechazo (mismo predicado de identidad) SIN exigir correo", () => {
    const f354 = M354.slice(M354.indexOf("create or replace function public.f354_destinatarios_rechazo"));
    const pred = (t: string) => t.match(/where a\.id = p_aviso[\s\S]*?order by/)![0].replace(/\s+/g, " ").replace(/\s*and nullif\(btrim\(coalesce\(u\.email, ''\)\), ''\) is not null/, "");
    assert.equal(pred(sql.slice(sql.indexOf("create or replace function public.f385_destinatarios_campana"))), pred(f354));
    assert.doesNotMatch(sql.slice(sql.indexOf("f385_destinatarios_campana")), /u\.email/);
  });
  test("es un disparador sobre el aviso durable (misma transacción), idempotente por (cuenta, soporte), sin retroactivo y sin tocar las funciones de soportes ni el correo", () => {
    assert.match(sql, /create trigger trg_f385_aviso_campana_rechazo after insert on public\.soporte_rechazo_aviso\s+for each row/);
    assert.match(sql, /on conflict \(usuario_id, soporte_id\) where tipo = 'soporte_pago_rechazado' and soporte_id is not null do nothing/);
    assert.match(sql, /create unique index if not exists uq_avisos_soporte_rechazado/);
    assert.doesNotMatch(sql, /create or replace function public\.(soporte_|f281_|f354_|registrar_abono)/, "no reemplaza ninguna función de soportes/pagos");
    assert.doesNotMatch(sql, /\binsert into public\.avisos[\s\S]*from public\.soporte_rechazo_aviso\s+a\b[\s\S]*;\s*$/m, "sin backfill");
    assert.doesNotMatch(sql, /\b(update|delete|truncate)\b/i);
    assert.doesNotMatch(sql, /grant execute on function public\.f385_aviso_campana_rechazo/i);
  });
  for (const f of ["preflight_385_soporte_rechazado_campana.sql", "postcheck_385_soporte_rechazado_campana.sql"]) {
    test(`${f}: UNA consulta de solo lectura con veredicto agregado`, () => {
      const t = leer(`supabase/scripts/${f}`);
      const c = sinComentarios(t).replace(/'(?:[^']|'')*'/g, "''");
      assert.equal((c.match(/;/g) ?? []).length, 1); assert.match(c.trim(), /;$/);
      assert.doesNotMatch(c, /\b(insert|update|delete|alter|create|drop|grant|revoke|truncate|lock)\b\s/i);
      assert.match(t, /'VEREDICTO'/);
    });
  }
});
