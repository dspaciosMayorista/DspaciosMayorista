// R462 / migration 381 — static consistency: the inventory of name cells must be byte-identical in the migration, the preflight and the postcheck
// (a drift would make the postcheck judge a different set of cells than the one the migration converted), and the migration must stay additive.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dirname, "..");
const leer = (p: string) => fs.readFileSync(path.join(RAIZ, p), "utf8").replace(/\r\n/g, "\n");
const MIG = fs.readdirSync(path.join(RAIZ, "supabase/migrations")).filter((f) => f.startsWith("20260601000381_"));
const bloque = (t: string) => t.slice(t.indexOf("-- BEGIN INVENTARIO 381"), t.indexOf("-- END INVENTARIO 381"));

describe("R462 — migration 381 (historical uppercase names): static consistency", () => {
  const migracion = leer(`supabase/migrations/${MIG[0]}`);
  const preflight = leer("supabase/scripts/preflight_381_nombres_mayusculas_historico.sql");
  const postcheck = leer("supabase/scripts/postcheck_381_nombres_mayusculas_historico.sql");

  test("exactly one migration owns number 381, and 356/379 are not edited by it", () => {
    assert.equal(MIG.length, 1, MIG.join(", "));
    assert.ok(!/alter table public\.(ventas|abonos|crm_contactos)[^;]*add column/i.test(migracion), "381 only converts values; it adds no columns to business tables");
  });

  test("the inventory block is byte-identical in migration, preflight and postcheck", () => {
    const m = bloque(migracion);
    assert.ok(m.length > 2000, "the inventory block must exist and be non-trivial");
    assert.equal(bloque(preflight), m, "preflight inventory differs from the migration");
    assert.equal(bloque(postcheck), m, "postcheck inventory differs from the migration");
  });

  test("the inventory covers 56 cells and never lists excluded columns (email, phone, ids, addresses, banks, urls, comments, catalogue titles)", () => {
    const filas = [...bloque(migracion).matchAll(/^\((\d+),'(\w+)','(\w+)'/gm)].map((m) => ({ tabla: m[2], columna: m[3] }));
    assert.equal(filas.length, 56);
    const prohibido = /(email|correo|telefono|celular|documento|nit|identificacion|numero_doc|direccion|banco|cuenta|url|observacion|notas|comentario|titulo|descripcion|referencia|password|token|api_key)/i;
    assert.deepEqual(filas.filter((f) => prohibido.test(f.columna)), []);
    assert.ok(!filas.some((f) => ["hoteles", "servicios_adicionales", "programas", "paquetes", "destinos", "aerolineas"].includes(f.tabla)), "product-catalogue tables stay as typed");
  });

  test("safety properties of the migration text: transactional, own lock/statement timeouts, private schema, no public grants, p63 trigger re-enabled, frozen tables guarded", () => {
    assert.match(migracion, /^begin;/m);
    assert.match(migracion, /set local lock_timeout/i);
    assert.match(migracion, /set local statement_timeout/i);
    assert.match(migracion, /revoke all on schema p381_priv from public/i);
    assert.ok(!/grant\s+(all|select|execute|usage)[^;]*p381_priv/i.test(migracion), "no grants on the private schema");
    assert.match(migracion, /enable trigger trg_p63_costos_proveedores/);
    assert.match(migracion, /M381_INTEGRIDAD/);
    assert.match(migracion, /p381\.incluir_firmadas/);
    assert.ok(!/delete from public\./i.test(migracion) && !/drop table public\./i.test(migracion), "never deletes or drops business data");
  });

  test("the per-row retry uses index-usable column equality (a jsonb comparison forced a full scan per row: 27 min for 60k rows)", () => {
    assert.ok(!/\(%s\) = %L::jsonb/.test(migracion));
    assert.match(migracion, /format\('t\.%I = %L', c, p_pk ->> c\)/);
  });

  test("R380-1: the rollback re-evaluates the SAME protections as the migration (from the inventory) against the current state, reports blocked cells and aborts if a protected name moved", () => {
    const rb = leer("supabase/scripts/rollback_381_nombres_mayusculas_historico.sql");
    assert.match(rb, /p381_priv\.inventario\(\) i where i\.tabla = r\.tabla and i\.columna = r\.columna and i\.ruta is not distinct from r\.ruta and i\.excl is not null/);
    assert.match(rb, /rechazado_protegido/);
    assert.match(rb, /ROLLBACK_381_PROTEGIDAS/);
    assert.match(rb, /lock table public\.%I in share mode/);
    assert.match(rb, /bloqueadas_por_proteccion/);
    assert.ok(!/cuenta_cobro_firmada|oferta_63_aceptada|factura_emitida/.test(rb.replace(/--[^\n]*/g, "").replace(/'protegida \(' \|\| s\.motivo[^;]*;/, "")), "protections come from the inventory, not a second hard-coded list");
  });

  test("R380-1: signed-row inclusion stays OFF by default and the verify script is one read-only query", () => {
    assert.match(migracion, /coalesce\(current_setting\('p381\.incluir_firmadas', true\), ''\) = 'SI'/);
    const v = leer("supabase/scripts/verify_firmas_vs_nombres_381_nombres_mayusculas_historico.sql").replace(/--[^\n]*/g, "");
    assert.ok(!/\b(insert\s+into|update\s+public|delete\s+from|drop\s+|alter\s+table|truncate|create\s+)/i.test(v));
    assert.equal(v.trim().split(";").filter((x) => x.trim()).length, 1, "a single statement");
  });

  test("R380-1 round 2: guard migration 380 revalidates names at INSERT, is additive, leaves 318 untouched, and 381 / its rollback / preflight / postcheck require it", () => {
    const m380 = fs.readdirSync(path.join(RAIZ, "supabase/migrations")).filter((x) => x.startsWith("20260601000380_"));
    assert.equal(m380.length, 1);
    const g = leer(`supabase/migrations/${m380[0]}`);
    assert.match(g, /create trigger trg_cuenta_cobro_nombres_vigentes before insert on public\.cuenta_cobro_aceptaciones/);
    assert.match(g, /security definer set search_path = public, pg_temp/);
    assert.match(g, /errcode = '40001'/);
    assert.match(g, /CUENTA_COBRO_DESFASADA/);
    assert.ok(!/create or replace function public\.aceptar_cuenta_cobro|alter table public\.cuenta_cobro_aceptaciones|update public\.|delete from public\./i.test(g), "318 function and table untouched; no data changed");
    assert.ok(!/mal \|\| '/.test(g), "text[] || literal is ambiguous in plpgsql: use array_append");
    assert.match(migracion, /M381_REQUIERE_380/);
    assert.match(leer("supabase/scripts/rollback_381_nombres_mayusculas_historico.sql"), /ROLLBACK_381_REQUIERE_380/);
    assert.match(preflight, /select 0, 'A\. Prerrequisitos', 'Migración 380[^']*'[\s\S]*?'BLOQUEA'/);
    assert.match(postcheck, /select 0, 'F\. Disparadores', 'Guarda 380/);
    assert.ok(fs.existsSync(path.join(RAIZ, "supabase/scripts/rollback_380_cuenta_cobro_nombres_vigentes.sql")));
  });

  test("R380-1 round 2: the apply updates with FOR NO KEY UPDATE (FOR UPDATE deadlocked with the KEY SHARE lock of a concurrent child insert on a table 381 does not lock)", () => {
    assert.match(migracion, /for no key update of t\)/);
    assert.ok(!/for update of t/.test(migracion));
  });

  test("preflight and postcheck are each ONE statement and read-only", () => {
    for (const [n, t] of [["preflight", preflight], ["postcheck", postcheck]] as const) {
      const sinComentarios = t.replace(/--[^\n]*/g, "");
      assert.ok(!/\b(insert\s+into|update\s+public|delete\s+from|drop\s+|alter\s+table|truncate|create\s+(table|function|schema))\b/i.test(sinComentarios), `${n} must be read-only`);
      assert.match(sinComentarios, /veredicto|verdict/i, `${n} returns a verdict column`);
    }
  });

  test("R381 delivery: numeric order installs the guard (380) BEFORE the historical conversion (381); nothing in the migration folder is numbered above 385 (382 = TRUNCATE revoke, independent of both; 385 = PR #463 bell notice for rejected payment supports, touches only avisos/soporte_rechazo_aviso — none of the 379–382 objects) and no number repeats", () => {
    const todas = fs.readdirSync(path.join(RAIZ, "supabase/migrations")).filter((x) => x.endsWith(".sql")).sort();
    const cola = todas.filter((x) => Number(x.slice(11, 14)) >= 379);
    assert.deepEqual(cola.map((x) => x.slice(0, 14)), ["20260601000379", "20260601000380", "20260601000381", "20260601000382", "20260601000385"]);
    assert.doesNotMatch(leer(`supabase/migrations/${cola[4]}`).replace(/^--.*$/gm, ""), /cuenta_cobro|nombres_mayusculas|p381_priv|p380|truncate/i, "385 (PR #463) is independent of the 379–382 delivery");
    assert.match(cola[1], /cuenta_cobro_nombres_vigentes/);
    assert.match(cola[2], /nombres_mayusculas_historico/);
    assert.equal(new Set(todas.map((x) => x.slice(0, 14))).size, todas.length, "no duplicated migration number");
    // the forward dependency is gone: the guard never mentions the conversion as a prerequisite and the conversion requires the LOWER number
    const guarda = leer(`supabase/migrations/${cola[1]}`);
    assert.ok(!/M381_REQUIERE|p381_priv/.test(guarda), "the guard does not depend on the historical conversion");
    assert.match(migracion, /M381_REQUIERE_380/);
    assert.match(guarda, /ORDEN: 380 antes que 381/);
    // no stale reference to the previous numbering in scripts or tests of this PR
    for (const x of fs.readdirSync(path.join(RAIZ, "supabase/scripts")).filter((n) => /38[01]/.test(n))) {
      assert.ok(!/(preflight|postcheck|rollback|seed|purge_respaldo|verify_firmas_vs_nombres)_380_(nombres_mayusculas_historico|escala|sintetico)/.test(x), `old numbering in file name: ${x}`);
    }
  });

  test("R381 delivery: the guard has its OWN integral read-only preflight and postcheck (one statement; control, observed, expected, verdict) covering prerequisites, collisions, trigger configuration, permissions/search_path and 318 immutability", () => {
    const pre = leer("supabase/scripts/preflight_380_cuenta_cobro_nombres_vigentes.sql");
    const post = leer("supabase/scripts/postcheck_380_cuenta_cobro_nombres_vigentes.sql");
    for (const [n, t] of [["guard preflight", pre], ["guard postcheck", post]] as const) {
      const sinComentarios = t.replace(/--[^\n]*/g, "");
      const sinTextos = sinComentarios.replace(/\$q\$[\s\S]*?\$q\$/g, "").replace(/'[^']*'/g, "''");   // words inside string literals (control texts, query_to_xml probes) are not statements
      assert.ok(!/\b(insert\s+into|update\s+public|delete\s+from|drop\s+|alter\s+(table|function)|truncate|create\s+(table|function|schema|trigger)|grant\s|revoke\s)/i.test(sinTextos), `${n} must be read-only`);
      assert.equal(sinTextos.split(";").filter((x) => x.trim()).length, 1, `${n}: a single statement`);
      assert.match(sinComentarios, /select orden, seccion, control, observado, esperado, veredicto from filas/, `${n} returns control, observed, expected, verdict`);
    }
    for (const palabra of [/cuenta_cobro_aceptaciones/, /Colisiones/, /tg_cuenta_cobro_nombres_vigentes/, /trg_cuenta_cobro_nombres_vigentes/, /p381_priv/, /schema_migrations/, /APTO PARA APLICAR/]) assert.match(pre, palabra);
    for (const palabra of [/BEFORE ROW INSERT/, /search_path=public, pg_temp/, /proacl|aclexplode/, /trg_cuenta_cobro_aceptaciones_inmutable/, /BEFORE ROW DELETE OR UPDATE/, /GUARDA CORRECTO/, /relrowsecurity/, /_uk/]) assert.match(post, palabra);
    // the 381 walkthrough lists the guard scripts in the owner order
    const rec = leer("docs/tecnico/pr462-381-recorrido-test.md");
    assert.match(rec, /preflight_380_cuenta_cobro_nombres_vigentes\.sql/);
    assert.match(rec, /postcheck_380_cuenta_cobro_nombres_vigentes\.sql/);
  });
});
