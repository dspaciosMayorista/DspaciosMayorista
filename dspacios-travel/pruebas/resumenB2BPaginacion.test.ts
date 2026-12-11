// Resumen B2B — recuperación COMPLETA de datos con orden estable y
// paginación de servidor. `resumenB2BActions.ts` reusa el MISMO motor ya
// probado (`ejecutarConsultaPaginada`, lib/tarifario/paginacion.ts —
// pruebas/paginacionResultadoRobusta.test.ts) en vez de un `.select()`
// simple, que el límite "Max rows" del proyecto puede truncar EN SILENCIO
// (mismo incidente ya documentado para `tarifario_resultado`).
//
// Este archivo prueba dos cosas separadas:
//  1. Wiring — resumenB2BActions.ts de verdad usa `ejecutarConsultaPaginada`
//     con un orden ESTABLE (`numero_contrato`/`id`, ambos PK sin empates)
//     para `ventas`/`aliados_b2b`/`aliados`, nunca un `.select()` crudo.
//  2. Volumen — con MÁS DE 1.000 filas y un backend que recorta cada
//     respuesta por debajo de lo pedido (igual que "Max rows" real), se
//     recuperan TODAS — incluida la ÚLTIMA, que debe afectar el ranking
//     final (se construye como el importe más alto, en la posición física
//     más alejada del primer recorte).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ejecutarConsultaPaginada } from "@/lib/tarifario/paginacion";
import { agruparFacturacionB2B, construirFacturacionB2B, ordenarRanking, type AliadoCatalogoRaw, type VentaB2BRaw } from "@/lib/finanzas/resumenB2B";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const leer = (rel: string) => readFileSync(join(raiz, rel), "utf8");

describe("Wiring — resumenB2BActions.ts usa el paginador robusto con orden estable", () => {
  test("usa ejecutarConsultaPaginada (no un .select() crudo) para ventas, aliados_b2b y aliados, con .order() por PK", () => {
    const src = leer("app/(dashboard)/dashboard/ventas/resumenB2BActions.ts");
    assert.match(src, /import \{ ejecutarConsultaPaginada \} from "@\/lib\/tarifario\/paginacion"/);
    const usos = src.match(/await ejecutarConsultaPaginada</g) ?? [];
    assert.equal(usos.length, 3, "ventas, aliados_b2b y aliados deben pasar por el paginador — se esperaban 3 usos");
    assert.match(src, /\.from\("ventas"\)[\s\S]*?\.order\("numero_contrato", \{ ascending: true \}\)[\s\S]*?\.range\(from, hasta\)/);
    assert.match(src, /\.from\("aliados_b2b"\)[\s\S]*?\.order\("id", \{ ascending: true \}\)[\s\S]*?\.range\(from, hasta\)/);
    assert.match(src, /\.from\("aliados"\)[\s\S]*?\.order\("id", \{ ascending: true \}\)[\s\S]*?\.range\(from, hasta\)/);
  });
});

// Servidor simulado: SIEMPRE recorta la respuesta a `maxFilasPorPagina`, sin
// importar cuántas se pidieron por `.range()` — reproduce el límite "Max
// Rows" de un proyecto Supabase real (Settings → API), que trunca la
// respuesta SIN error. Mismo patrón que pruebas/paginacionResultadoRobusta.test.ts.
function backendSimulado<T>(dataset: T[], maxFilasPorPagina: number) {
  const construirPagina = async (from: number, hasta: number) => {
    const pedida = dataset.slice(from, hasta + 1);
    return { data: pedida.slice(0, maxFilasPorPagina), error: null as null };
  };
  return { construirPagina };
}

describe("Volumen — más de 1.000 registros: ninguno se pierde, y el ÚLTIMO afecta el ranking final", () => {
  test("1.200 ventas B2B + la última (aliado nuevo, importe más alto) queda #1 del ranking de Facturación", async () => {
    const N = 1200;
    const cat = new Map<number, AliadoCatalogoRaw>();
    const ventas: VentaB2BRaw[] = Array.from({ length: N }, (_, i) => {
      const aliadoId = (i % 50) + 1; // 50 aliados "viejos", repartidos a lo largo de todo el dataset
      cat.set(aliadoId, { id: aliadoId, nombre: `Aliado ${aliadoId}`, tipo: "agencia" });
      return {
        numero_contrato: `B2B-${String(i + 1).padStart(5, "0")}`,
        aliado_id: aliadoId,
        moneda: "COP",
        precio_venta: 1_000_000, // parejo: ningún aliado viejo gana por volumen
        estado: "confirmado",
        fecha_venta: "2026-04-01",
        comision_estado: null,
        comision_b2b: null,
      };
    });
    // La fila 1.200ª (ÚLTIMA, posición física más lejana a cualquier primer
    // recorte de "Max rows") es de un aliado NUEVO con el importe más alto —
    // si se perdiera, el ranking #1 sería otro aliado.
    const ALIADO_NUEVO = 9001;
    cat.set(ALIADO_NUEVO, { id: ALIADO_NUEVO, nombre: "Aliado recién creado", tipo: "freelance" });
    ventas[N - 1] = { ...ventas[N - 1], numero_contrato: "B2B-ULTIMO", aliado_id: ALIADO_NUEVO, precio_venta: 999_000_000 };

    // "Max rows" simulado = 97 (no múltiplo de 1000/N, para que el recorte real caiga en medio de páginas desiguales).
    const srv = backendSimulado(ventas, 97);
    const { data, error } = await ejecutarConsultaPaginada<VentaB2BRaw>(srv.construirPagina);
    assert.equal(error, null);
    assert.ok(data, "debe traer datos");
    assert.equal(data!.length, N, "ninguna fila se pierde, ni siquiera por un recorte desigual");
    assert.ok(data!.some((v) => v.numero_contrato === "B2B-ULTIMO"), "la última fila del dataset SÍ llega");

    const filas = construirFacturacionB2B(data!, cat);
    const ranking = ordenarRanking(agruparFacturacionB2B(filas), "importe_desc", (r) => r.total, (r) => r.aliadoNombre);
    assert.equal(ranking[0].aliadoId, ALIADO_NUEVO, "el aliado de la ÚLTIMA fila del dataset debe quedar #1 — si se hubiera truncado, no aparecería en absoluto");
    assert.equal(ranking[0].total, 999_000_000);
  });
});
