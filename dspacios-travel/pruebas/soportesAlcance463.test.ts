// PR #463 (alcance «soportes de pago») — guardas estáticas del ALCANCE: este PR lleva solo la cadena de soportes (339 → 345 → 354) y su preflight/postcheck integral.
// El comportamiento nativo está en supabase/scripts/real_463/alcance_soportes_463.mjs (37 casos) y en las pruebas *.pg.ts de soportes.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const base = (r: string) => new URL(`../${r}`, import.meta.url);
const leer = (r: string) => readFileSync(base(r), "utf8").replace(/\r\n/g, "\n");
const sinComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const MIG = readdirSync(base("supabase/migrations/")).filter((f) => f.endsWith(".sql")).sort();
const num = (f: string) => Number(f.slice(11, 14));

describe("alcance · migraciones", () => {
  test("las únicas migraciones nuevas respecto de main son la 339, la 345 y la 354 (ninguna de la cadena heredada de otra línea de trabajo)", () => {
    const heredadas = [327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 340, 341, 342, 343, 344, 346, 347, 348, 349, 383, 384];
    for (const n of heredadas) assert.equal(MIG.filter((f) => num(f) === n).length, 0, `la ${n} no va en este PR`);
    for (const n of [339, 345, 354]) assert.equal(MIG.filter((f) => num(f) === n).length, 1, `existe una sola ${n}`);
    assert.equal(MIG.filter((f) => num(f) > 382).length, 0, "no se añade ninguna migración por encima de la 382 de main (ni se reutilizan números aplicados en TEST)");
  });
  test("ninguna migración de soportes toca objetos de otras líneas de trabajo", () => {
    for (const n of [339, 345, 354]) {
      const f = MIG.find((x) => num(x) === n)!;
      const sql = sinComentarios(leer(`supabase/migrations/${f}`));
      assert.doesNotMatch(sql, /solicitudes_proveedor|conjuntos_fechas|cotizacion_programa|contrato_trm_costo|contrato_guardas_config|hotel_codigos_promocion|referidos|presencia/i, `${f} solo toca soportes`);
    }
  });
});

describe("alcance · preflight/postcheck integrales", () => {
  for (const f of ["preflight_463_soporte_alcance.sql", "postcheck_463_soporte_alcance.sql"]) {
    test(`${f}: UNA consulta de solo lectura con control, observado, esperado y veredicto agregado`, () => {
      const sql = leer(`supabase/scripts/${f}`);
      const c = sinComentarios(sql).replace(/'(?:[^']|'')*'/g, "''");
      assert.equal((c.match(/;/g) ?? []).length, 1); assert.match(c.trim(), /;$/);
      assert.doesNotMatch(c, /\b(insert|update|delete|alter|create|drop|grant|revoke|truncate|lock)\b\s/i);
      assert.match(sql, /'VEREDICTO'/); assert.match(sql, /estado/);
    });
  }
  test("el preflight distingue las cuatro etapas y nunca manda repetir una migración ya instalada", () => {
    const sql = leer("supabase/scripts/preflight_463_soporte_alcance.sql");
    for (const t of ["etapa 0 (solo main)", "etapa 1 (la 339 YA está)", "etapa 2 (339 y 345 YA están)", "SIN CAMBIOS", "NO APLICAR — falta una dependencia de main", "NO APLICAR — definiciones incompatibles"]) assert.ok(sql.includes(t), t);
    assert.match(sql, /NO repetir la 339/); assert.match(sql, /NO repetir 339 ni 345/);
  });
  test("R463-N1: ambos scripts verifican la firma EXACTA de registrar_abono_moneda (313) y la ejecución efectiva de service_role, sin tocar grants", () => {
    const sig = "public.registrar_abono_moneda(text,text,uuid,numeric,numeric,text,text,date,boolean,uuid,text)";
    for (const f of ["preflight_463_soporte_alcance.sql", "postcheck_463_soporte_alcance.sql"]) {
      const sql = leer(`supabase/scripts/${f}`);
      assert.ok(sql.includes(`to_regprocedure('${sig}')`), `${f}: firma exacta`);
      assert.match(sql, /has_function_privilege\('service_role', to_regprocedure\('public\.registrar_abono_moneda\([^']*'\), 'EXECUTE'\)/);
      assert.match(sql, /not has_function_privilege\('anon'/); assert.match(sql, /not has_function_privilege\('authenticated'/);
      assert.doesNotMatch(sinComentarios(sql).replace(/'(?:[^']|'')*'/g, "''"), /\b(grant|revoke)\b/i);
      assert.doesNotMatch(sql, /where p\.proname = 'registrar_abono_moneda'\)\s*,\s*''/, "no basta con que exista ALGUNA función con ese nombre");
    }
  });
  test("preflight y postcheck comparten los mismos md5 por etapa (una sola fuente de verdad copiada, no dos definiciones distintas)", () => {
    const md5 = (t: string) => new Set(t.match(/'[0-9a-f]{32}'/g));
    const a = md5(leer("supabase/scripts/preflight_463_soporte_alcance.sql")), b = md5(leer("supabase/scripts/postcheck_463_soporte_alcance.sql"));
    assert.deepEqual([...a].sort(), [...b].sort());
  });
  test("cada md5 de las 8 funciones de la 354 coincide con el que verifica preflight_354 (mismo valor, dos scripts)", () => {
    const p354 = leer("supabase/scripts/preflight_354_soportes_eliminar_aceptar.sql"), integral = leer("supabase/scripts/preflight_463_soporte_alcance.sql");
    for (const h of ["5d19f96aa882f3014df3122396570c99", "277c76e9558c2c4964fb46a2af8b1d85", "bf608cc85a2202428d9f66d168ff766d", "57840e47b4c86daa7c98a28e6012ac63", "6c2ae7e0a675c5edd275537977f247f6", "1eb7d11f736dbc7117cc1c857a093a7b", "9bbca598c56ea9affd60ef17dcb16b6d", "68f1a7b6e8062523e149720f546d93b2"]) {
      assert.ok(p354.includes(h) && integral.includes(h), h);
    }
  });
});

describe("alcance · código", () => {
  test("de la infraestructura de solicitudes a proveedor solo viaja el transporte de correo que usa el aviso de rechazo", () => {
    assert.deepEqual(readdirSync(base("lib/solicitudProveedor/")).sort(), ["transporte.ts"]);
    assert.match(leer("lib/soportes/rechazo.ts"), /\.\.\/solicitudProveedor\/transporte\.ts/);
  });
  test("ninguna pieza ajena entra: sin carpeta de conjuntos de fechas, de avisos de pago a proveedor ni editor de vuelos", () => {
    for (const r of ["app/(dashboard)/dashboard/pagos/avisos", "lib/solicitudProveedor/servicio.ts", "lib/solicitudProveedor/cargar.ts", "lib/calc/conjuntosFechas.ts"]) assert.equal(existsSync(base(r)), false, r);
  });
  test("el cupo adicional vive en UN lugar y las dos entradas internas de abono aceptan un soporte", () => {
    assert.match(leer("lib/soportes/archivo.ts"), /export const SOPORTES_ADICIONALES = 1/);
    for (const f of ["app/(dashboard)/dashboard/contratos/[numero]/AbonoForm.tsx", "app/(dashboard)/dashboard/cartera/CarteraList.tsx"]) assert.match(leer(f), /SelectorSoporteAbono/, f);
    assert.match(leer("app/(dashboard)/dashboard/contratos/actions.ts"), /registrar_abono_con_soporte/);
  });
});
