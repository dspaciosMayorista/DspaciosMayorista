// #461 (tarea 19) — Corre en test:unit, con el MISMO arnés en memoria que
// pruebas/programaReservaPrecio57.test.ts (pruebas/support/fechaNegocioArnes.ts):
// ejecuta la Server Action REAL (`reservarPrograma`/`terminosB2BPrograma`)
// contra una base en memoria que entiende exactamente las mismas consultas y
// RPCs que PostgREST, así que lo que se verifica aquí es el código de
// producción, no una reimplementación de la fórmula.
//
// Dos pendientes del Coordinador:
//   1) `categoriaId` ajena (de OTRO programa) debe rechazarse ANTES de leer
//      precios y de numerar — sin venta, CxP, comisión ni RPC.
//   2) Recorrido que confirma los IMPORTES PERSISTIDOS (no solo la fórmula
//      pura, que ya cubre pruebas/matrizPvpProveedor461.test.ts): con
//      acomodación "sencilla" (1 pax) y pvp_proveedor = 1.000, la fila real
//      de `cuentas_por_pagar.valor_total` y de `aliados_b2b.comision_valor`
//      que la reserva deja en la base.
import { MOMENTOS, reloj, soltarReloj, usarBD } from "./support/fechaNegocioArnes.ts";
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";

const { reservarPrograma, terminosB2BPrograma } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");

type Fila = Record<string, unknown>;

beforeEach(() => reloj(MOMENTOS[0][1]));
afterEach(() => soltarReloj());

// ── Semillas (mismo patrón que programaReservaPrecio57.test.ts) ────────────
const programa = (id: number, over: Fila = {}): Fila => ({
  id, nombre: `Programa ${id}`, subtitulo: null, moneda: "COP", pct_mk: 0.25, pct_fee_tarjeta: 0.03,
  asistencia_medica_dia: 0, modo_precio: "categoria", modo_precio_matriz: "pvp_proveedor", dias: 4, noches: 3, proveedor_id: 9,
  vigencia_desde: null, vigencia_hasta: null, edad_nino_min: 2, edad_nino_max: 11, edad_infante_max: 1,
  condicion_pago_tipo: "anticipo_saldo", condicion_pago_pct_inicial: 0.3, condicion_pago_dias_saldo: 30,
  restriccion_comercial: "normal",
  regla_comisionable: false, regla_comisionable_modalidad_mk: "historica",
  regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0, regla_comisionable_pct_comision: null,
  regla_comisionable_impuesto_por_acomodacion: false, pct_participacion_b2b: 0.5,
  proveedores: { nombre: "Operador", aplica_retencion: false, pct_retencion: 0 },
  programa_destinos_fijos: null, publicado: true,
  ...over,
});
const diasDe = (progId: number, n: number): Fila[] => Array.from({ length: n }, (_, i) => ({ programa_id: progId, dia: i + 1, titulo: `Día ${i + 1}`, desayuno: false, almuerzo: false, cena: false, descripcion: "x" }));
const categoria = (id: number, programaId: number, over: Fila = {}): Fila => ({ id, programa_id: programaId, orden: 0, nombre: "Estándar", ...over });
const precioSencilla = (categoriaId: number, pvpProveedor: number): Fila => ({ categoria_id: categoriaId, acomodacion: "sencilla", neto: null, pvp_proveedor: pvpProveedor, bajo_solicitud: false });

const ALIADOS = [{ id: 5, nombre: "Viajes Sol", tipo: "agencia", pct_comision: 0.1, activo: true, nit: "900123456", tipo_documento: "NIT", telefono: "6010000", email: "sol@agencia.co", direccion: "Cra 1 # 2-3" }];
const conAliados = (base: Record<string, Fila[]>) => ({
  ...base, aliados: ALIADOS,
  parametros_tributarios: [{ parametro: "COMISION_FREELANCE", valor: 0.08 }],
  usuarios: [{ id: "u-arnes", rol: "venta", activo: true, tenant: "mayorista" }],
});

const RPCS = { congelar_condiciones_contrato: () => "OK", registrar_comision_b2b_reserva: () => 501 };

const entrada = (over: Fila = {}) => ({
  programaId: 3, categoriaId: 20, fechaIda: "2027-05-01", paxPorAcom: { sencilla: 1 }, ninos: 0,
  cliente: { nombres: "Ana", apellidos: "Ruiz", tipoDoc: "CC", numeroDoc: "1010", telefono: "300", email: "" },
  tipoAsesor: "interno" as const, asesorInterno: "Asesor", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",
  plazo: "2027-04-01", pasajeros: [] as never[], precioConfirmado: 0,
  ...over,
});

const TABLAS_DE_ESCRITURA = ["ventas", "contrato_items", "contrato_hoteles", "contrato_pasajeros", "cuentas_por_pagar", "asientos_contables", "asiento_lineas", "aliados_b2b"];
function afirmarSinEscrituras(bd: ReturnType<typeof usarBD>) {
  for (const t of TABLAS_DE_ESCRITURA) assert.equal(bd.filas(t).length, 0, `no debe haber filas en ${t}`);
  assert.equal(bd.llamadasRpc.length, 0, "no debe haber ninguna RPC (ni de condiciones, ni de comisión)");
}

// ── 1) Categoría ajena: dos programas, categoría del OTRO ──────────────────
test("categoriaId de OTRO programa se rechaza antes de leer precios y de numerar — sin venta, CxP ni comisión", async () => {
  const progA = programa(3);
  const progB = programa(4);
  const catA = categoria(20, 3); // pertenece al programa 3
  const catB = categoria(21, 4); // pertenece al programa 4 — NO al 3
  const bd = usarBD({
    programa_dias: [...diasDe(3, 4), ...diasDe(4, 4)],
    programas: [progA, progB],
    programa_salidas: [],
    programa_categorias: [catA, catB],
    programa_precios: [precioSencilla(20, 1000), precioSencilla(21, 1000)],
  }, RPCS);

  // programaId=3 (progA) pero categoriaId=21 (de progB): debe rechazarse.
  const r = await reservarPrograma(entrada({ programaId: 3, categoriaId: 21, precioConfirmado: 1000 }));
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /no pertenece a este programa/);
  afirmarSinEscrituras(bd);
});

test("categoriaId inexistente también se rechaza igual (no solo la de otro programa)", async () => {
  const progA = programa(3);
  const catA = categoria(20, 3);
  const bd = usarBD({
    programa_dias: diasDe(3, 4), programas: [progA], programa_salidas: [],
    programa_categorias: [catA], programa_precios: [precioSencilla(20, 1000)],
  }, RPCS);
  const r = await reservarPrograma(entrada({ programaId: 3, categoriaId: 999, precioConfirmado: 1000 }));
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /no pertenece a este programa/);
  afirmarSinEscrituras(bd);
});

test("control: la MISMA categoría propia (20, del programa 3) sí reserva — el candado no bloquea el camino normal", async () => {
  const progA = programa(3);
  const catA = categoria(20, 3);
  const bd = usarBD({
    programa_dias: diasDe(3, 4), programas: [progA], programa_salidas: [],
    programa_categorias: [catA], programa_precios: [precioSencilla(20, 1000)],
  }, RPCS);
  const r = await reservarPrograma(entrada({ programaId: 3, categoriaId: 20, precioConfirmado: 1000 }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(bd.filas("ventas")[0].precio_venta, 1000);
});

// ── 2) Importes PERSISTIDOS — B2B, matriz 'pvp_proveedor', 1 pax (sencilla) ─
// Confirma la vista previa real (terminosB2BPrograma, el MISMO camino que usa
// ProgramaReservaForm.tsx) antes de reservar — igual patrón que
// `reservarB2B`/`reservarB2BCategoria` de programaReservaPrecio57.test.ts.
async function reservarB2BMatriz(progOver: Fila) {
  const prog = programa(3, progOver);
  const catA = categoria(20, 3);
  const bd = usarBD(conAliados({
    programa_dias: diasDe(3, 4), programas: [prog], programa_salidas: [],
    programa_categorias: [catA], programa_precios: [precioSencilla(20, 1000)],
  }), RPCS);
  const base = entrada({ tipoAsesor: "agencia" as const, agenciaNombre: "Viajes Sol", aliadoId: 5, modoCompra: "comisionable" as const, precioConfirmado: 1000 });
  const previa = await terminosB2BPrograma({ ...base, pasajeros: [] });
  assert.ok(previa.ok && previa.comisionPrograma, `la vista previa no debe bloquear: ${JSON.stringify(previa)}`);
  const cp = (previa as { comisionPrograma: { importe: number; pctProveedor: number; pctParticipacion: number } }).comisionPrograma;
  const comisionProgramaConfirmada = { importe: cp.importe, pctProveedor: cp.pctProveedor, pctParticipacion: cp.pctParticipacion, moneda: "COP" };
  const r = await reservarPrograma({ ...base, comisionProgramaConfirmada });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { bd, r, venta: bd.filas("ventas")[0], aliadoB2B: bd.filas("aliados_b2b")[0] };
}

test("PVP $1.000, base completa (comisión 10%, participación 50%) -> ventas.precio_venta=1.000, CxP (cuentas_por_pagar.valor_total)=900, aliados_b2b.comision_valor=50", async () => {
  const { venta, aliadoB2B, bd } = await reservarB2BMatriz({ regla_comisionable_modo: "ninguno", regla_comisionable_valor: 0, regla_comisionable_pct_comision: 10, pct_participacion_b2b: 0.5 });
  assert.equal(venta.precio_venta, 1000, "el cliente paga el PVP completo (modoCompra comisionable)");
  const [cxp] = bd.filas("cuentas_por_pagar").filter((c) => c.numero_contrato === venta.numero_contrato);
  assert.ok(cxp, "debe existir la cuenta por pagar al proveedor del programa");
  assert.equal(cxp.valor_total, 900, "neto a pagar al proveedor: 1.000 - 10% de comisión = 900");
  assert.equal(aliadoB2B.comision_valor, 50, "comisión del aliado: base 1.000 × 10% × 50% = 50");
  assert.equal(aliadoB2B.numero_contrato, venta.numero_contrato);
});

test("PVP $1.000, base $800 (pct 20% + comisión 10%, participación 50%) -> CxP=920, comisión B2B=40", async () => {
  const { venta, aliadoB2B, bd } = await reservarB2BMatriz({ regla_comisionable_modo: "pct", regla_comisionable_valor: 20, regla_comisionable_pct_comision: 10, pct_participacion_b2b: 0.5 });
  assert.equal(venta.precio_venta, 1000);
  const [cxp] = bd.filas("cuentas_por_pagar").filter((c) => c.numero_contrato === venta.numero_contrato);
  assert.ok(cxp, "debe existir la cuenta por pagar al proveedor del programa");
  assert.equal(cxp.valor_total, 920, "base 800 (1.000 - 20%) menos 10% de comisión (80) = 920 a pagar al proveedor");
  assert.equal(aliadoB2B.comision_valor, 40, "comisión del aliado: base 800 × 10% × 50% = 40");
});
