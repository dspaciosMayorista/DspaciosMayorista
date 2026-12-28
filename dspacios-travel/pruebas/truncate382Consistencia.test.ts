// R462 / migration 382 — static guard: the migration only revokes TRUNCATE on the acceptance table from anon/authenticated, nothing can silently re-grant it, and the checks stay single read-only statements.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dirname, "..");
const leer = (p: string) => fs.readFileSync(path.join(RAIZ, p), "utf8").replace(/\r\n/g, "\n");
const MIG = fs.readdirSync(path.join(RAIZ, "supabase/migrations")).filter((f) => f.startsWith("20260601000382_"));
const sinComentarios = (t: string) => t.replace(/--.*$/gm, "");

describe("R462 — migration 382 (REVOKE TRUNCATE on cuenta_cobro_aceptaciones): static consistency", () => {
  const migracion = leer(`supabase/migrations/${MIG[0]}`);
  const codigo = sinComentarios(migracion);

  test("exactly one migration owns number 382 and it is transactional", () => {
    assert.equal(MIG.length, 1, MIG.join(", "));
    assert.match(migracion, /^begin;/m);
    assert.match(migracion, /^commit;/m);
  });

  test("its only REVOKE is TRUNCATE on that table from anon and authenticated; no CASCADE, GRANT, role/default-privilege/RLS/trigger changes, no service_role", () => {
    const revokes = [...codigo.matchAll(/^\s*revoke\b[^;]*;/gim)].map((m) => m[0].replace(/\s+/g, " ").trim());
    assert.deepEqual(revokes, ["revoke truncate on table public.cuenta_cobro_aceptaciones from anon, authenticated;"]);
    assert.ok(!/\bcascade\b|\bgrant\b|alter default privileges|alter role|create role|alter table|create trigger|drop trigger|service_role/i.test(codigo));
  });

  test("it fails closed when the privilege cannot be removed this way, naming the route, and when 318 is missing", () => {
    assert.match(codigo, /M382_TRUNCATE_PERSISTE/);
    assert.match(codigo, /M382_REQUIERE_318/);
    assert.match(codigo, /has_table_privilege\(rol, t, 'TRUNCATE'\)/);
  });

  test("no ordinary rollback script exists (it would re-grant the unsafe permission)", () => {
    assert.deepEqual(fs.readdirSync(path.join(RAIZ, "supabase/scripts")).filter((f) => /^rollback_382/.test(f)), []);
  });

  test("preflight and postcheck are ONE read-only statement each and return control / observed / expected / verdict", () => {
    for (const f of ["preflight_382_cuenta_cobro_aceptaciones_sin_truncate.sql", "postcheck_382_cuenta_cobro_aceptaciones_sin_truncate.sql"]) {
      const t = sinComentarios(leer(`supabase/scripts/${f}`)).trim();
      const sinCadenas = t.replace(/\$q\$[\s\S]*?\$q\$/g, "''").replace(/'(?:[^']|'')*'/g, "''");
      assert.match(t, /^with\b/i, f);
      assert.ok(!/;/.test(sinCadenas.replace(/;\s*$/, "")), `${f}: more than one statement`);
      assert.ok(!/\b(insert\s+into|update\s+\w|delete\s+from|truncate\s+\w|alter\s|drop\s|create\s|grant\s|revoke\s)/i.test(sinCadenas), `${f}: write/DDL verb`);
      assert.match(t, /select orden, seccion, control, observado, esperado, veredicto from filas/);
    }
    assert.match(leer("supabase/scripts/preflight_382_cuenta_cobro_aceptaciones_sin_truncate.sql"), /YA CORRECTO · NADA QUE APLICAR/);
  });
});
