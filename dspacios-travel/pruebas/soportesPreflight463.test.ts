// PR #463 · R463-1 / R463-3 — guardas estáticas (sin base, sin red):
//   · los md5 de las 8 funciones que lleva el preflight/postcheck 354 son EXACTAMENTE los de la migración 354 (una sola fuente de verdad, sin pegar nada a mano);
//   · los scripts no vuelven a pedir editar la migración, y cada uno es UNA sola consulta de solo lectura;
//   · todo llamador real de registrar un abono pasa el soporte elegido (el defecto R463-1 era justo que nadie lo pasaba);
//   · el texto de los errores de aceptación.
// El comportamiento contra PostgreSQL real está en supabase/scripts/real_463/preflight_postcheck_463.mjs y pruebas/soportesAceptar463.pg.ts.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { mensajeAceptarSoporte } from "../lib/soportes/aceptar.ts";

const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const MIGRACION = leer("supabase/migrations/20260601000354_soportes_eliminar_aceptar.sql");
const PREFLIGHT = leer("supabase/scripts/preflight_354_soportes_eliminar_aceptar.sql");
const POSTCHECK = leer("supabase/scripts/postcheck_354_soportes_eliminar_aceptar.sql");

// `if v_rechazar not in ('antes', 'despues') then` → función → [antes, despues]
const VARIABLES: Record<string, string> = {
  v_rechazar: "soporte_rechazar", v_corregir: "soporte_corregir", v_retirar: "soporte_retirar", v_reemplazar: "soporte_reemplazar",
  v_reclamar: "soporte_rechazo_aviso_reclamar", v_cerrar: "soporte_rechazo_aviso_cerrar", v_no_borrar: "f281_soportes_no_borrar", v_update: "f281_soportes_update",
};
function listasDeLaMigracion(): Record<string, [string, string]> {
  const r: Record<string, [string, string]> = {};
  for (const m of MIGRACION.matchAll(/if (v_[a-z_]+) not in \('([0-9a-f]{32})', '([0-9a-f]{32})'\) then/g)) if (VARIABLES[m[1]]) r[VARIABLES[m[1]]] = [m[2], m[3]];
  return r;
}
const sinComentarios = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("R463-3 · una sola fuente de verdad para los md5", () => {
  const migracion = listasDeLaMigracion();
  test("la migración 354 lleva las 8 listas (antes/después)", () => {
    assert.deepEqual(Object.keys(migracion).sort(), Object.values(VARIABLES).sort());
  });
  test("el preflight lleva, para cada función, el MISMO par antes/después que la migración", () => {
    for (const [fn, [antes, despues]] of Object.entries(migracion)) {
      const fila = new RegExp(`\\('${fn}',\\s*'[^']+',\\s*'${antes}',\\s*'${despues}'\\)`);
      assert.match(PREFLIGHT, fila, `preflight: ${fn} debe llevar ${antes} / ${despues}`);
    }
    assert.equal([...PREFLIGHT.matchAll(/\('[a-z0-9_]+',\s*'public\.[^']+',\s*'[0-9a-f]{32}',\s*'[0-9a-f]{32}'\)/g)].length, 8, "exactamente 8 funciones en el preflight");
  });
  test("el postcheck lleva el md5 «después» de cada función (el que deja la 354)", () => {
    for (const [fn, [, despues]] of Object.entries(migracion)) {
      assert.match(POSTCHECK, new RegExp(`\\('${fn}',\\s*'[^']+',\\s*'${despues}'\\)`), `postcheck: ${fn} debe llevar ${despues}`);
    }
    assert.equal([...POSTCHECK.matchAll(/\('[a-z0-9_]+',\s*'public\.[^']+',\s*'[0-9a-f]{32}'\)/g)].length, 8, "exactamente 8 funciones en el postcheck");
  });
});

describe("R463-3 · los scripts no piden reescribir la migración y son UNA consulta de solo lectura", () => {
  for (const [nombre, sql] of [["preflight", PREFLIGHT], ["postcheck", POSTCHECK]] as const) {
    test(`${nombre}: sin instrucciones de pegar hashes ni placeholders PENDIENTE_PREFLIGHT`, () => {
      assert.doesNotMatch(sql, /PENDIENTE_PREFLIGHT/);
      assert.doesNotMatch(sinComentarios(sql), /copia los|pegar este valor|reemplazando los placeholders/i);
    });
    test(`${nombre}: una sola sentencia (un único «;» final) y ninguna escritura`, () => {
      const cuerpo = sinComentarios(sql).replace(/'(?:[^']|'')*'/g, "''");
      assert.equal((cuerpo.match(/;/g) ?? []).length, 1, "un único punto y coma");
      assert.match(cuerpo.trim(), /;$/);
      assert.doesNotMatch(cuerpo, /\b(insert|update|delete|alter|create|drop|grant|revoke|truncate)\b\s/i, "solo lectura");
    });
    test(`${nombre}: el VEREDICTO se calcula sobre TODAS las filas de control (agregado, no una lista aparte)`, () => {
      assert.match(sql, /count\(\*\) filter \(where/);
      assert.match(sql, /string_agg\(control/);
    });
  }
});

describe("R463-1 · todo llamador de producción pasa el soporte elegido", () => {
  const raiz = new URL("../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  function archivos(dir: string): string[] {
    return readdirSync(dir).flatMap((n) => {
      const ruta = join(dir, n);
      if (n === "node_modules" || n === ".next" || n.startsWith(".")) return [];
      return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
    });
  }
  const produccion = ["app", "components", "lib"].flatMap((d) => archivos(join(raiz, d)));
  test("los llamadores de registrarAbono / registrarAbonoCartera son SOLO los dos formularios reales, y ambos pasan e.soporteId", () => {
    const llamadores: { archivo: string; texto: string }[] = [];
    const rel = (f: string) => f.replace(/\\/g, "/").replace(raiz.replace(/\\/g, "/"), "");
    for (const f of produccion) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\b(registrarAbono|registrarAbonoCartera)\(([^;\n]*)/g)) {
        if (/export async function/.test(src.slice(Math.max(0, m.index! - 30), m.index!))) continue;
        llamadores.push({ archivo: rel(f), texto: `${m[1]}(${m[2].slice(0, 160)}` });
        assert.match(m[2], /e\.soporteId|soporteId\)/, `${f}: ${m[1]} no pasa el soporte elegido`);
      }
    }
    assert.deepEqual(llamadores.map((l) => l.archivo).sort(), [
      "app/(dashboard)/dashboard/cartera/CarteraList.tsx", "app/(dashboard)/dashboard/cartera/actions.ts", "app/(dashboard)/dashboard/contratos/[numero]/AbonoForm.tsx",
    ], "un llamador nuevo debe pasar el soporte y añadirse aquí a propósito");
  });
  test("el servidor solo usa registrar_abono_con_soporte con un id entero positivo (nunca con 0/NaN/texto)", () => {
    const src = readFileSync(join(raiz, "app/(dashboard)/dashboard/contratos/actions.ts"), "utf8");
    assert.match(src, /Number\.isInteger\(soporteId\) && \(soporteId as number\) > 0/);
    assert.match(src, /sId == null \? "registrar_abono_moneda" : "registrar_abono_con_soporte"/);
    assert.match(src, /\.\.\.\(sId == null \? \{\} : \{ p_soporte_id: sId \}\)/);
  });
  test("el cargador del portal pide abono_id (R463-2): sin esa columna el componente no puede distinguir lo aceptado", () => {
    const src = readFileSync(join(raiz, "lib/soportes/servidor.ts"), "utf8");
    assert.match(src, /const COLUMNAS = "id, numero_contrato, nombre_original, mime, size_bytes, subido_en, abono_id"/);
    assert.match(src, /abono_id: number \| null/);
  });
});

describe("R463-1 · errores de la base al aceptar un soporte", () => {
  const casos: [string, RegExp][] = [
    ["SOPORTE_ABONO_CONTRATO: el soporte 5 es del contrato DTM-1, no de DTM-2.", /otro contrato/],
    ["SOPORTE_YA_ACEPTADO: el soporte 5 ya está vinculado a otro abono.", /ya quedó vinculado/],
    ["SOPORTE_NO_VIGENTE: el soporte 5 no está vigente (rechazado, reemplazado o retirado); no se puede aceptar.", /ya no está vigente/],
    ["SOPORTE_ARCHIVADO: el soporte 5 pertenece a un contrato que ya no existe.", /contrato que ya no existe/],
    ["SOPORTE_INEXISTENTE: el soporte 5 no existe.", /no existe/],
  ];
  for (const [crudo, esperado] of casos) test(`${crudo.split(":")[0]} → mensaje claro que dice que no se registró nada`, () => {
    const m = mensajeAceptarSoporte(crudo);
    assert.match(m ?? "", esperado); assert.match(m ?? "", /No se registró nada/);
  });
  test("un error que no es de soporte se deja tal cual (null)", () => {
    assert.equal(mensajeAceptarSoporte("FIN_CONTRATO_NO_ENCONTRADO: nada"), null);
    assert.equal(mensajeAceptarSoporte(undefined), null);
  });
});
