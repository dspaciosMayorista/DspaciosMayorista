// #461 ronda 8b — la lectura de la configuración de servicios adicionales FALLA CERRADO: ningún código de error (ni «tabla inexistente») se toma por «sin servicios»; así un servicio OBLIGATORIO
// nunca se omite en silencio. Además el guardado es UNA llamada atómica a la función de la base (sin upsert y borrado separados) y la reserva trata estos fallos como errores técnicos antes de numerar.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cargarServiciosPrograma, MENSAJE_LECTURA_SERVICIOS } from "../lib/programas/serviciosAdicionalesDatos461.ts";

type Resp = { data?: unknown; error?: { code?: string; message?: string } | null };
// Cliente de prueba: cada tabla devuelve lo programado; cualquier método encadenable devuelve el mismo objeto «esperable».
function admin(tablas: Record<string, Resp>) {
  const usadas: string[] = [];
  const consulta = (t: string) => {
    const r = tablas[t] ?? { data: [], error: null };
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit", "maybeSingle"]) c[m] = () => c;
    c.then = (ok: (v: Resp) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve({ data: r.data ?? null, error: r.error ?? null }).then(ok, ko);
    return c;
  };
  return { cliente: { from: (t: string) => { usadas.push(t); return consulta(t); }, rpc: () => ({ then: (ok: (v: Resp) => unknown) => Promise.resolve({ data: { disponible: false }, error: null }).then(ok) }) } as never, usadas };
}
const CFG = [{ servicio_id: 7, origen: "obligatorio", modo: "persona", pct_mk: 0.2 }];
const SRV = [{ id: 7, nombre: "Tour", categoria: "tour_traslado", moneda: "COP", liquidacion: "paquete", proveedor_id: 3, proveedores: { id: 3, nombre: "P", aplica_retencion: false, pct_retencion: 0 } }];

test("CUALQUIER error al leer la configuración falla cerrado — incluidos 42P01, PGRST200 y PGRST205, que antes se tomaban por «sin servicios»", async () => {
  for (const code of ["42P01", "PGRST200", "PGRST205", "42501", "57014", "XX000", undefined]) {
    const { cliente } = admin({ programa_servicios: { data: null, error: { code, message: "boom" } } });
    const r = await cargarServiciosPrograma(cliente, 1);
    assert.equal(r.ok, false, `código ${code}: debe fallar cerrado`);
    assert.equal(r.ok ? "" : r.error, MENSAJE_LECTURA_SERVICIOS);
  }
});

test("sin configuración guardada (lectura correcta y vacía) = sin servicios; es lo ÚNICO que se toma por «ninguno»", async () => {
  const { cliente } = admin({ programa_servicios: { data: [], error: null } });
  const r = await cargarServiciosPrograma(cliente, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.ok ? r.datos.configs : null, []);
});

test("un error al leer el catálogo, las tarifas por grupo o las vigencias también falla cerrado (con una configuración que incluye un servicio obligatorio)", async () => {
  for (const tabla of ["servicios_adicionales", "servicio_tarifa_pax", "servicio_temporadas"]) {
    const t: Record<string, Resp> = { programa_servicios: { data: CFG }, servicios_adicionales: { data: SRV }, servicio_tarifa_pax: { data: [] }, servicio_temporadas: { data: [{ servicio_id: 7, nombre: "V" }] } };
    t[tabla] = { data: null, error: { code: "42501", message: "permission denied" } };
    const { cliente } = admin(t);
    const r = await cargarServiciosPrograma(cliente, 1);
    assert.equal(r.ok, false, `${tabla}: debe fallar cerrado`);
    assert.equal(r.ok ? "" : r.error, MENSAJE_LECTURA_SERVICIOS);
  }
});

test("un servicio configurado que NO aparece en el catálogo leído es una configuración inconsistente: se rechaza (no se asume que no existe)", async () => {
  const { cliente } = admin({ programa_servicios: { data: CFG }, servicios_adicionales: { data: [] }, servicio_tarifa_pax: { data: [] }, servicio_temporadas: { data: [] } });
  const r = await cargarServiciosPrograma(cliente, 1);
  assert.equal(r.ok, false);
});

test("lectura completa y correcta: devuelve la configuración con su origen obligatorio", async () => {
  const { cliente } = admin({ programa_servicios: { data: CFG }, servicios_adicionales: { data: SRV }, servicio_tarifa_pax: { data: [] }, servicio_temporadas: { data: [{ servicio_id: 7, nombre: "V", fecha_inicio: "2027-01-01", fecha_fin: "2027-12-31", precio_persona: 80000 }] } });
  const r = await cargarServiciosPrograma(cliente, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.ok ? r.datos.configs.map((c) => [c.servicioId, c.origen]) : null, [[7, "obligatorio"]]);
});

// ── Cableado (el código fuente): guardado atómico y fallo cerrado en la reserva y en las páginas ──
const leer = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("el guardado del editor es UNA llamada a la función atómica; ya no hay upsert ni borrado sueltos sobre programa_servicios", () => {
  const src = leer("app/(dashboard)/dashboard/producto/programas/actions.ts");
  const ini = src.indexOf("export async function guardarServiciosPrograma");
  const cuerpo = src.slice(ini, src.indexOf("\n}\n", ini));
  assert.match(cuerpo, /sb\.rpc\("programa_guardar_servicios"/);
  assert.doesNotMatch(cuerpo, /from\("programa_servicios"\)/, "ninguna escritura directa a la tabla");
  assert.doesNotMatch(cuerpo, /\.upsert\(|\.delete\(\)/, "ni upsert ni delete separados");
});

test("el cargador no interpreta ningún código de error como «sin servicios»", () => {
  const src = leer("lib/programas/serviciosAdicionalesDatos461.ts");
  assert.doesNotMatch(src, /42P01|PGRST205|PGRST200/.test(src) ? /\[".*(42P01|PGRST205|PGRST200).*"\]\.includes/ : /$^/, "sin lista de códigos tolerados");
  assert.doesNotMatch(src, /return \{ ok: true, datos: vacio \};\s*\n\s*return \{ ok: false/, "no hay una rama que convierta un error en vacío");
});

test("la reserva falla cerrado ANTES de numerar: sin clave de servicio o con un error de lectura no se reserva (ni siquiera sin servicios elegidos)", () => {
  const src = leer("app/(dashboard)/dashboard/reservar/actions.ts");
  const ini = src.indexOf("3.b3) #461");
  const fin = src.indexOf("3.c) #57", ini);
  const bloque = src.slice(ini, fin);
  assert.match(bloque, /if \(!process\.env\.SUPABASE_SERVICE_ROLE_KEY\) \{\s*\n\s*return _errorValidacionPrograma\(/, "sin clave de servicio: error técnico");
  assert.doesNotMatch(bloque, /if \(serviciosSeleccion\.length\) return/, "ya no se omite la lectura cuando no hay servicios elegidos");
  assert.match(bloque, /if \(!dsv\.ok\) \{[\s\S]*?registrarFalloLecturaServicios\([\s\S]*?elevarEstadoFlujo\(estado, "error"\);[\s\S]*?return \{ ok: false, error: dsv\.error \};/, "el error de lectura se registra como técnico y se devuelve");
  // y todo esto ocurre antes de numerar: «siguienteNumeroContrato» / la RPC atómica B2B vienen DESPUÉS del bloque
  const numerar = src.indexOf("siguienteNumeroContrato(tenant)", ini);
  assert.ok(numerar > fin, "la numeración sucede después de leer los servicios");
});

test("las páginas de reserva y de edición fallan cerrado ante un error de lectura de la configuración", () => {
  const reserva = leer("app/(dashboard)/dashboard/reservar/programa/[id]/page.tsx");
  assert.match(reserva, /errorServicios \? \(/);
  assert.match(reserva, /data-testid="error-lectura-servicios"/);
  const editor = leer("app/(dashboard)/dashboard/producto/programas/[id]/page.tsx");
  assert.match(editor, /serviciosError=\{!!\(errServiciosConfig \|\| errServiciosCatalogo\)\}/);
  const comp = leer("app/(dashboard)/dashboard/producto/programas/[id]/ProgramaEditor.tsx");
  assert.match(comp, /if \(errorLectura\) \{\s*\n\s*return \(/, "con error de lectura no se renderiza el editor ni el botón de guardar");
});
