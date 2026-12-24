// Corre en test:unit (glob pruebas/**/*.test.ts). Usa el arnés en memoria de
// pruebas/support/fechaNegocioArnes.ts (el mismo de fechaNegocioReservasContratos.react.ts).
//
// #57 — `reservarPrograma` REAL contra la BD en memoria del arnés:
//   · paridad: la ficha (`getProgramaDetalle`) y la reserva leen la MISMA BD y
//     cobran el mismo importe, con noches explícitas / NULL y modalidad nueva;
//   · confirmación del precio: si cambió, NO se crea contrato, CxP ni asientos,
//     se devuelve el nuevo importe y hace falta aceptarlo; un segundo cambio en
//     el reintento exige otra confirmación;
//   · regresión del contrato (venta, ítems, condición de pago, CxP y su asiento);
//   · base comisionable B2B: `ventas.impuesto` solo con impuesto del proveedor
//     verificable (modo `impuesto` con tarifa de proveedor).
import { DIA_BOGOTA, MOMENTOS, asientos, reloj, soltarReloj, usarBD } from "./support/fechaNegocioArnes.ts";
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";

const { reservarPrograma, terminosB2BPrograma } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");
const { getProgramaDetalle } = await import("../lib/programas.ts");
const { totalDesdePrecios } = await import("../lib/programas/precioReserva57.ts");
const { calcularNetoPrograma, calcularNetoProgramaConModalidad } = await import("../lib/calc/programaPrecio.ts");
const { paxDeAcomodacion } = await import("../lib/acomodaciones.ts");

type Fila = Record<string, unknown>;
type BD = ReturnType<typeof usarBD>;

beforeEach(() => reloj(MOMENTOS[0][1]));
afterEach(() => soltarReloj());

// ── Semillas ───────────────────────────────────────────────────────────────
const programa = (over: Fila = {}): Fila => ({
  id: 3, nombre: "Circuito Andino", subtitulo: null, moneda: "USD", pct_mk: 0.15, pct_fee_tarjeta: 0.03,
  asistencia_medica_dia: 4, modo_precio: "salida", dias: 8, noches: 7, proveedor_id: 9,
  vigencia_desde: null, vigencia_hasta: null, edad_nino_min: 2, edad_nino_max: 11, edad_infante_max: 1,
  condicion_pago_tipo: "anticipo_saldo", condicion_pago_pct_inicial: 0.3, condicion_pago_dias_saldo: 30,
  restriccion_comercial: "normal",
  regla_comisionable: false, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "pct",
  regla_comisionable_valor: 0, regla_comisionable_pct_comision: 0, regla_comisionable_impuesto_por_acomodacion: false,
  proveedores: { nombre: "Operador Andes", aplica_retencion: false, pct_retencion: 0 },
  programa_destinos_fijos: null,
  ...over,
});
const salida = (over: Fila = {}): Fila => ({
  id: 11, programa_id: 3, orden: 0, etiqueta: "Marzo", fecha_desde: "2027-03-01", fecha_hasta: "2027-03-08",
  noches: null, columna: null, bajo_solicitud: false,
  neto_sencilla: 1400, neto_doble: 1000, neto_triple: 900, neto_multiple: null, neto_nino: 700,
  tarifa_sencilla: null, tarifa_doble: null, tarifa_triple: null, tarifa_multiple: null,
  impuesto_sencilla: null, impuesto_doble: null, impuesto_triple: null, impuesto_multiple: null,
  ...over,
});
// PR #409: reservar exige el itinerario completo (días 1..N del programa) en TODOS los modos.
const diasDe = (n: number): Fila[] => Array.from({ length: n }, (_, i) => ({ programa_id: 3, dia: i + 1, titulo: `Día ${i + 1}`, desayuno: false, almuerzo: false, cena: false, descripcion: "x" }));
const seed = (prog: Fila, salidas: Fila[]) => ({
  programa_dias: diasDe(Number(prog.dias ?? 8)),
  programas: [prog],
  programa_salidas: salidas,
  programa_categorias: [],
  programa_precios: [],
});
const RPCS = { congelar_condiciones_contrato: () => "OK", registrar_comision_b2b_reserva: () => 501 };

// PR #409 — B2B en Programas: aliado del catálogo (5 = agencia con 10 % propio, 6 = freelance sin % propio) y personal interno autorizado.
const ALIADOS = [
  { id: 5, nombre: "Viajes Sol", tipo: "agencia", pct_comision: 0.1, activo: true, nit: "900123456", tipo_documento: "NIT", telefono: "6010000", email: "sol@agencia.co", direccion: "Cra 1 # 2-3" },
  { id: 6, nombre: "Freelance Luna", tipo: "freelance", pct_comision: null, activo: true, nit: "52111222", tipo_documento: "CC", telefono: null, email: null, direccion: null },
  { id: 8, nombre: "Agencia Comision Alta", tipo: "agencia", pct_comision: 0.6, activo: true, nit: "900777", tipo_documento: "NIT", telefono: null, email: null, direccion: null },
  { id: 7, nombre: "Agencia Dormida", tipo: "agencia", pct_comision: 0.1, activo: false, nit: "900", tipo_documento: "NIT", telefono: null, email: null, direccion: null },
];
const conAliados = (base: Record<string, Fila[]>) => ({ ...base, aliados: ALIADOS, parametros_tributarios: [{ parametro: "COMISION_FREELANCE", valor: 0.08 }], usuarios: [{ id: "u-arnes", rol: "venta", activo: true, tenant: "mayorista" }] });

const entrada = (over: Fila = {}) => ({
  programaId: 3, categoriaId: 11, salidaId: 11, fechaIda: "2027-03-01", paxPorAcom: { doble: 1 }, ninos: 0,
  cliente: { nombres: "Ana", apellidos: "Ruiz", tipoDoc: "CC", numeroDoc: "1010", telefono: "300", email: "" },
  tipoAsesor: "interno" as const, asesorInterno: "Asesor", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",
  plazo: "2027-02-01", pasajeros: [] as never[], precioConfirmado: 0,
  ...over,
});

/** El importe que muestra la ficha (y por tanto el formulario) para la selección. */
async function importeFicha(bd: BD, sel: { salidaId?: number; categoriaId?: number; habs: Record<string, number>; ninos: number }) {
  const det = await getProgramaDetalle(bd.sb as never, 3);
  assert.ok(det);
  const precios = sel.salidaId != null
    ? det.salidas.find((s) => s.id === sel.salidaId)!.precios
    : det.categorias.find((c) => c.id === sel.categoriaId)!.precios;
  const adultos = precios.filter((p) => p.acomodacion !== "nino" && p.pvp != null).map((p) => ({ acomodacion: p.acomodacion, pvp: p.pvp }));
  const precioNino = precios.find((p) => p.acomodacion === "nino")?.pvp ?? null;
  return totalDesdePrecios({ adultos, precioNino, habitaciones: sel.habs, ninos: sel.ninos });
}

const TABLAS_DE_ESCRITURA = ["ventas", "contrato_items", "contrato_hoteles", "contrato_pasajeros", "cuentas_por_pagar", "asientos_contables", "asiento_lineas", "aliados_b2b"];
function afirmarSinEscrituras(bd: BD) {
  for (const t of TABLAS_DE_ESCRITURA) assert.equal(bd.filas(t).length, 0, `no debe haber filas en ${t}`);
  assert.equal(bd.llamadasRpc.length, 0, "no debe haber RPC de escritura (condiciones, pasajeros…)");
  const a = (globalThis as unknown as { __arnesFechas: { seq?: number } }).__arnesFechas;
  assert.equal(a.seq, undefined, "no se debe consumir un número de contrato");
}

// ── Paridad ficha == reserva ───────────────────────────────────────────────
test("salida con noches NULL: la reserva cobra lo que muestra la ficha (asistencia por los 8 días del programa, no 7)", async () => {
  const bd = usarBD(seed(programa(), [salida()]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  assert.equal(esperado, 1252 * 2, "doble = 2 pax; PVP/persona 1.252 con 8 días de asistencia");
  const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  const [venta] = bd.filas("ventas");
  assert.equal(venta.precio_venta, esperado);
  assert.equal(venta.moneda, "USD");
  // Las fechas del viaje NO cambian: el regreso sigue siendo ida + (días − 1).
  assert.equal(venta.fecha_regreso, "2027-03-08");
});

test("salida con noches explícitas: se usan esas noches (7) y la ficha coincide", async () => {
  const bd = usarBD(seed(programa(), [salida({ noches: 7 })]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  assert.equal(esperado, 1247 * 2);
  const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(bd.filas("ventas")[0].precio_venta, esperado);
});

test("modalidad nueva con tarifa de proveedor: la reserva cobra el precio de la ficha (1.129), no el del neto histórico (1.135)", async () => {
  const prog = programa({
    regla_comisionable: true, regla_comisionable_modalidad_mk: "base_neta_impuestos_al_final",
    regla_comisionable_modo: "pct", regla_comisionable_valor: 3, regla_comisionable_pct_comision: 10,
  });
  const bd = usarBD(seed(prog, [salida({ neto_doble: 903, tarifa_doble: 1000 })]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  assert.equal(esperado, 1129 * 2);
  const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(bd.filas("ventas")[0].precio_venta, 1129 * 2);
});

test("modo categoría COP con fee: borde de redondeo 3.701.000 por persona y total = ficha", async () => {
  const prog = programa({ moneda: "COP", modo_precio: "categoria", pct_mk: 0.3, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 5 });
  const bd = usarBD({
    programa_dias: diasDe(Number(prog.dias ?? 8)), programas: [prog], programa_salidas: [], programa_categorias: [{ id: 5, programa_id: 3, orden: 0, nombre: "Turista" }],
    programa_precios: [{ categoria_id: 5, acomodacion: "doble", neto: 2_590_000, bajo_solicitud: false }, { categoria_id: 5, acomodacion: "nino", neto: 1_000_000, bajo_solicitud: false }],
  }, RPCS);
  const esperado = await importeFicha(bd, { categoriaId: 5, habs: { doble: 1 }, ninos: 1 });
  assert.equal(esperado, 3_701_000 * 2 + 1_429_000, "2 pax + 1 niño");
  const r = await reservarPrograma(entrada({ categoriaId: 5, salidaId: undefined, paxPorAcom: { doble: 1 }, ninos: 1, precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  const [venta] = bd.filas("ventas");
  assert.equal(venta.precio_venta, esperado);
  const items = bd.filas("contrato_items");
  const sumaItems = items.reduce((s, i) => s + Number(i.tarifa_adulto) * Number(i.adultos) + Number(i.tarifa_nino) * Number(i.ninos), 0);
  assert.equal(sumaItems, esperado, "los ítems del contrato suman el total cobrado");
});

// ── Confirmación del precio ────────────────────────────────────────────────
test("precio distinto al confirmado: devuelve el nuevo importe y NO crea contrato, CxP, asientos ni número", async () => {
  const bd = usarBD(seed(programa(), [salida()]), RPCS);
  const r = await reservarPrograma(entrada({ precioConfirmado: 2400 }));
  assert.equal(r.ok, false);
  assert.ok(!r.ok && "cambioPrecio" in r);
  if (!r.ok && "cambioPrecio" in r) assert.deepEqual(r.cambioPrecio, { anterior: 2400, nuevo: 2504, moneda: "USD" });
  afirmarSinEscrituras(bd);
});

test("sin importe confirmado (o NaN / negativo) no se reserva y se devuelve el importe a confirmar", async () => {
  for (const malo of [undefined, null, Number.NaN, -5]) {
    const bd = usarBD(seed(programa(), [salida()]), RPCS);
    const r = await reservarPrograma(entrada({ precioConfirmado: malo as never }));
    assert.equal(r.ok, false, String(malo));
    if (!r.ok && "cambioPrecio" in r) { assert.equal(r.cambioPrecio.anterior, null); assert.equal(r.cambioPrecio.nuevo, 2504); }
    else assert.fail("debía devolver cambioPrecio");
    afirmarSinEscrituras(bd);
  }
});

test("aceptación expresa y SEGUNDO cambio: cada reintento recalcula; solo el importe vigente crea el contrato", async () => {
  const bd = usarBD(seed(programa(), [salida()]), RPCS);
  // 1) el usuario confirmó un importe viejo.
  const r1 = await reservarPrograma(entrada({ precioConfirmado: 2400 }));
  assert.ok(!r1.ok && "cambioPrecio" in r1);
  const nuevo1 = !r1.ok && "cambioPrecio" in r1 ? r1.cambioPrecio.nuevo : -1;
  assert.equal(nuevo1, 2504);
  afirmarSinEscrituras(bd);
  // 2) el programa se edita ANTES del reintento (el proveedor sube el markup).
  bd.filas("programas")[0].pct_mk = 0.2;
  const r2 = await reservarPrograma(entrada({ precioConfirmado: nuevo1 }));
  assert.ok(!r2.ok && "cambioPrecio" in r2, "el importe aceptado dejó de ser vigente: otra confirmación");
  const nuevo2 = !r2.ok && "cambioPrecio" in r2 ? r2.cambioPrecio.nuevo : -1;
  assert.notEqual(nuevo2, nuevo1);
  if (!r2.ok && "cambioPrecio" in r2) assert.equal(r2.cambioPrecio.anterior, nuevo1);
  afirmarSinEscrituras(bd);
  // 3) acepta el vigente: ahora sí.
  const r3 = await reservarPrograma(entrada({ precioConfirmado: nuevo2 }));
  assert.equal(r3.ok, true, JSON.stringify(r3));
  assert.equal(bd.filas("ventas").length, 1);
  assert.equal(bd.filas("ventas")[0].precio_venta, nuevo2);
});

test("otros rechazos tampoco escriben (acomodación sin precio, selección vacía)", async () => {
  const bd = usarBD(seed(programa(), [salida()]), RPCS);
  const a = await reservarPrograma(entrada({ paxPorAcom: { cuadruple: 1 }, precioConfirmado: 1 }));
  assert.equal(a.ok, false);
  const b = await reservarPrograma(entrada({ paxPorAcom: {}, ninos: 0, precioConfirmado: 1 }));
  assert.equal(b.ok, false);
  afirmarSinEscrituras(bd);
});

// ── Regresión del contrato ─────────────────────────────────────────────────
test("regresión: venta pendiente, ítems, condición de pago congelada, CxP al proveedor (neto × pax) y su asiento", async () => {
  const prog = programa({ moneda: "COP", modo_precio: "categoria", pct_mk: 0.1, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, dias: 5, noches: 4 });
  const bd = usarBD({
    programa_dias: diasDe(Number(prog.dias ?? 8)), programas: [prog], programa_salidas: [], programa_categorias: [{ id: 5, programa_id: 3, nombre: "Turista" }],
    programa_precios: [{ categoria_id: 5, acomodacion: "doble", neto: 1_000_000, bajo_solicitud: false }],
  }, RPCS);
  const esperado = await importeFicha(bd, { categoriaId: 5, habs: { doble: 1 }, ninos: 0 });
  assert.equal(esperado, 1_112_000 * 2);
  const r = await reservarPrograma(entrada({ categoriaId: 5, salidaId: undefined, fechaIda: "2026-10-30", plazo: "2026-10-10", precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  const [venta] = bd.filas("ventas");
  assert.equal(venta.estado, "pendiente");
  assert.equal(venta.tipo_paquete, "programa");
  assert.equal(venta.pax, 2);
  assert.equal(venta.costo_receptivo, 2_000_000);
  assert.equal(venta.impuesto, undefined, "un interno B2C no recibe impuesto");
  const [item] = bd.filas("contrato_items");
  assert.equal(item.descripcion, "1 hab Doble (2 pax) · Turista");
  const congelar = bd.llamadasRpc.find((c) => c.fn === "congelar_condiciones_contrato");
  assert.ok(congelar);
  const [fila] = congelar!.args.p_snapshot as Array<{ valor_componente: number; monto_exigido: number }>;
  assert.equal(fila.valor_componente, esperado);
  const [cxp] = bd.filas("cuentas_por_pagar");
  assert.equal(cxp.tipo_proveedor, "programa");
  assert.equal(cxp.valor_total, 2_000_000);
  assert.equal(cxp.fecha_obligacion, DIA_BOGOTA);
  assert.equal(asientos(bd, "cxp").length, 1);
});

// ── Base comisionable B2B ──────────────────────────────────────────────────
const reglaImpuesto = (modo: string, valor: number) => programa({
  regla_comisionable: true, regla_comisionable_modalidad_mk: "base_neta_impuestos_al_final",
  regla_comisionable_modo: modo, regla_comisionable_valor: valor, regla_comisionable_pct_comision: 10,
});
// El neto persistido debe ser el VIGENTE de la regla (lo exige la reserva en modalidad nueva).
const salidaConTarifa = (modo: "pct" | "impuesto" | "ninguno" = "pct", valor = 3) =>
  salida({
    tarifa_doble: 1000,
    neto_doble: calcularNetoProgramaConModalidad({ tarifa: 1000, modo, valor, pctComision: 10 }, "base_neta_impuestos_al_final").neto,
  });

// 355 — la comisión B2B del PROGRAMA (base × %proveedor/100 × %participación) ya NO es
// la del % general del aliado: hay que confirmarla, igual que el precio (#57). Se pide la
// vista previa REAL (mismo camino que `ProgramaReservaForm.tsx`) en vez de adivinar el
// importe a mano — así esta prueba sigue sirviendo aunque la fórmula cambie otra vez.
async function reservarB2B(prog: Fila, sal: Fila, over: Fila = {}) {
  const bd = usarBD(conAliados(seed(prog, [sal])), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: Number(over.ninos ?? 0) });
  const base = entrada({ tipoAsesor: "agencia", agenciaNombre: "Viajes Sol", aliadoId: 5, modoCompra: "comisionable", precioConfirmado: esperado, ...over });
  const previa = await terminosB2BPrograma({ ...base, pasajeros: [] });
  const comisionProgramaConfirmada = previa.ok && previa.comisionPrograma
    ? { importe: previa.comisionPrograma.importe, pctProveedor: previa.comisionPrograma.pctProveedor, pctParticipacion: previa.comisionPrograma.pctParticipacion, moneda: String(prog.moneda ?? "COP") }
    : null;
  const r = await reservarPrograma({ ...base, comisionProgramaConfirmada });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { bd, r, venta: bd.filas("ventas")[0], esperado };
}

test("B2B, modo impuesto con tarifa de proveedor: ventas.impuesto = impuesto verificable × pax (2 pax)", async () => {
  const { venta, esperado } = await reservarB2B(reglaImpuesto("impuesto", 120), salidaConTarifa("impuesto", 120));
  assert.equal(venta.impuesto, 240);
  assert.equal(venta.tipo_asesor, "agencia");
  assert.equal(venta.precio_venta, esperado, "el impuesto no cambia el precio cobrado");
});

test("B2B, modo pct: la reducción de base NO es impuesto → ventas.impuesto sin escribir (aunque montoNoComisionable > 0)", async () => {
  const { venta, r } = await reservarB2B(reglaImpuesto("pct", 3), salidaConTarifa());
  assert.equal(venta.impuesto, undefined);
  assert.ok(r.ok && !r.advertencias, "sin aviso: la regla pct no declara impuesto");
});

test("B2B, modo ninguno: la regla no informa impuesto", async () => {
  const { venta } = await reservarB2B(reglaImpuesto("ninguno", 0), salidaConTarifa("ninguno", 0));
  assert.equal(venta.impuesto, undefined);
});

test("B2B, modo impuesto SIN tarifa de proveedor en la acomodación y % del proveedor > 0: sin evidencia de base → se rechaza, no se aprueba $0 (461)", async () => {
  const prog = reglaImpuesto("impuesto", 120);
  const bd = usarBD(conAliados(seed(prog, [salida()])), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const base = entrada({ tipoAsesor: "agencia", agenciaNombre: "Viajes Sol", aliadoId: 5, modoCompra: "comisionable", precioConfirmado: esperado });
  const previa = await terminosB2BPrograma({ ...base, pasajeros: [] });
  assert.equal(previa.ok, false, "la vista previa tampoco muestra una comisión inventada");
  const r = await reservarPrograma({ ...base, comisionProgramaConfirmada: null });
  assert.equal(r.ok, false);
  assert.match(String((r as { error?: string }).error), /base comisionable verificable del proveedor/);
  assert.equal(bd.filas("ventas").length, 0, "nada se numera ni se crea");
  assert.equal(bd.llamadasRpc.filter((c) => c.fn === "programa_crear_venta_b2b_atomica").length, 0, "ni siquiera se llama la RPC atómica");
});

test("B2B, modo impuesto SIN tarifa de proveedor con 0% EXPLÍCITO: se genera con comisión $0, sin aviso de configuración, y reporta el residual (461)", async () => {
  const prog = programa({
    regla_comisionable: true, regla_comisionable_modalidad_mk: "base_neta_impuestos_al_final",
    regla_comisionable_modo: "impuesto", regla_comisionable_valor: 120, regla_comisionable_pct_comision: 0,
  });
  const { venta, r } = await reservarB2B(prog, salida());
  assert.equal(venta.impuesto, undefined);
  assert.equal(venta.comision_b2b, 0);
  assert.ok(r.ok && r.advertencias?.some((a) => /Base comisionable B2B/.test(a)), "reporta el residual, no lo oculta");
  assert.ok(!(r.ok && r.advertencias?.some((a) => /Configura la comisión del proveedor/.test(a))), "0% explícito no es 'sin configurar'");
});

test("B2B, modo impuesto con niño: el niño no tiene tarifa de proveedor → el impuesto cubre solo a los adultos y se avisa", async () => {
  const { venta, r } = await reservarB2B(reglaImpuesto("impuesto", 120), salidaConTarifa("impuesto", 120), { ninos: 1 });
  assert.equal(venta.impuesto, 240);
  assert.ok(r.ok && r.advertencias?.some((a) => /1 pasajero\(s\) sin impuesto/.test(a)));
});

test("interno (B2C): nunca se escribe ventas.impuesto, aunque haya fuente fiscal", async () => {
  const bd = usarBD(seed(reglaImpuesto("impuesto", 120), [salidaConTarifa("impuesto", 120)]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(bd.filas("ventas")[0].impuesto, undefined);
});

test("la reserva B2B de un programa no escribe aliados_b2b por su cuenta: la comisión la crea la transacción atómica (355), una sola vez (sin tocar históricos)", async () => {
  const { bd, r } = await reservarB2B(reglaImpuesto("impuesto", 120), salidaConTarifa("impuesto", 120));
  assert.ok(r.ok);
  // 355 (ronda de atomicidad): numerar + crear la venta + registrar su comisión ahora
  // viven en UNA sola RPC (`programa_crear_venta_b2b_atomica`) — ya no hay un `insert`
  // de `ventas` aparte en TypeScript ni una llamada independiente a
  // `registrar_comision_b2b_programa`; por eso la fila de `aliados_b2b` SÍ existe
  // (la crea esa misma transacción), una sola vez, ligada al contrato numerado.
  assert.equal(bd.filas("aliados_b2b").length, 1);
  assert.equal(bd.filas("aliados_b2b")[0].numero_contrato, bd.filas("ventas")[0].numero_contrato);
  const llamadas = bd.llamadasRpc.filter((c) => c.fn === "programa_crear_venta_b2b_atomica");
  assert.equal(llamadas.length, 1);
  assert.equal(bd.llamadasRpc.filter((c) => c.fn === "registrar_comision_b2b_reserva").length, 0, "programas usa su propia RPC, nunca la de tarifario/paquetes");
});

// 355 (ronda 10 del dueño) — distinguir 0% CONFIGURADO de sin-configurar. En modo
// categoría (matriz), sin configurar NUNCA bloquea la reserva: genera comisión $0 de
// respaldo y avisa al personal interno — nunca al aliado. Un 0% EXPLÍCITO también
// deja comisión $0, pero sin aviso (es una configuración válida, no un olvido).
async function reservarB2BCategoria(pctComisionProveedor: number | null) {
  const prog = programa({ moneda: "COP", modo_precio: "categoria", regla_comisionable_pct_comision: pctComisionProveedor, pct_participacion_b2b: 0.5 });
  const bd = usarBD(conAliados({
    programa_dias: diasDe(Number(prog.dias ?? 8)), programas: [prog], programa_salidas: [],
    programa_categorias: [{ id: 5, programa_id: 3, orden: 0, nombre: "Turista" }],
    programa_precios: [{ categoria_id: 5, acomodacion: "doble", neto: 1_000_000, bajo_solicitud: false }],
  }), RPCS);
  const esperado = await importeFicha(bd, { categoriaId: 5, habs: { doble: 1 }, ninos: 0 });
  const base = entrada({ categoriaId: 5, salidaId: undefined, tipoAsesor: "agencia", agenciaNombre: "Viajes Sol", aliadoId: 5, modoCompra: "comisionable", precioConfirmado: esperado });
  const previa = await terminosB2BPrograma({ ...base, pasajeros: [] });
  assert.ok(previa.ok && previa.comisionPrograma, `la previa no debe bloquear en modo matriz: ${JSON.stringify(previa)}`);
  const cp = (previa as { comisionPrograma: { importe: number; pctProveedor: number; pctParticipacion: number } }).comisionPrograma;
  const comisionProgramaConfirmada = { importe: cp.importe, pctProveedor: cp.pctProveedor, pctParticipacion: cp.pctParticipacion, moneda: "COP" };
  const r = await reservarPrograma({ ...base, comisionProgramaConfirmada });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { bd, r, venta: bd.filas("ventas")[0] };
}
const AVISO_CONFIGURAR = "Configura la comisión del proveedor para este programa.";

test("355 — excepción de matriz: proveedor SIN CONFIGURAR en modo categoría genera comisión $0 y avisa al personal (nunca bloquea)", async () => {
  const { r, venta } = await reservarB2BCategoria(null);
  assert.equal(venta.comision_b2b, 0);
  assert.ok(r.ok && r.advertencias?.includes(AVISO_CONFIGURAR), `debe avisar al personal: ${JSON.stringify(r.ok ? r.advertencias : null)}`);
});

test("355 — control: 0% EXPLÍCITO en modo categoría también da comisión $0, pero SIN el aviso de configuración incompleta", async () => {
  const { r, venta } = await reservarB2BCategoria(0);
  assert.equal(venta.comision_b2b, 0);
  assert.ok(r.ok && !(r.advertencias ?? []).includes(AVISO_CONFIGURAR), `0% explícito no debe avisar: ${JSON.stringify(r.ok ? r.advertencias : null)}`);
});

// ── PR #409 — B2B en Programas: elección EXPRESA de PVP o NETO ─────────────────
test("B2B sin elegir PVP o NETO: se rechaza antes de numerar y de toda escritura (antes se generaba sin comisión)", async () => {
  const bd = usarBD(conAliados(seed(programa(), [salida()])), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const r = await reservarPrograma(entrada({ tipoAsesor: "agencia", aliadoId: 5, precioConfirmado: esperado }));
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /PVP.*NETO/);
  afirmarSinEscrituras(bd);
  assert.equal(bd.llamadasRpc.filter((c) => c.fn === "registrar_comision_b2b_reserva").length, 0);
});

test("B2B sin aliado del catálogo, con aliado inactivo o de otro tipo: se rechaza sin escribir", async () => {
  for (const [aliadoId, tipoAsesor, esperadoMsg] of [[undefined, "agencia", /catálogo/], [7, "agencia", /inactivo/], [6, "agencia", /tipo/]] as const) {
    const bd = usarBD(conAliados(seed(programa(), [salida()])), RPCS);
    const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
    const r = await reservarPrograma(entrada({ tipoAsesor, aliadoId, modoCompra: "comisionable", precioConfirmado: esperado }));
    assert.equal(r.ok, false, String(aliadoId));
    assert.match(r.ok ? "" : r.error, esperadoMsg);
    afirmarSinEscrituras(bd);
  }
});

test("B2B a PVP: cobra el total, la comisión queda pendiente, cliente = la persona, y el aliado sale del catálogo (no del texto del navegador)", async () => {
  const { venta, esperado, bd } = await reservarB2B(programa(), salida(), { agenciaNombre: "Texto libre que no manda", modoCompra: "comisionable" });
  assert.equal(venta.precio_venta, esperado);
  assert.equal(venta.modo_compra, "comisionable");
  assert.equal(venta.comision_estado, "pendiente");
  // 355 — la comisión B2B de un PROGRAMA ya no sale del % general del aliado (10 % de
  // Viajes Sol): sale de `regla_comisionable_pct_comision` del programa, que este
  // fixture base deja en 0 (sin configurar) -> comisión 0, igual criterio que
  // infante/mascota sin tarifa cargada (no es un error, es "no aplica").
  assert.equal(venta.comision_b2b, 0, "el programa base no configuró regla_comisionable_pct_comision");
  assert.equal(venta.aliado_id, 5);
  assert.equal(venta.agencia_nombre, "VIAJES SOL");
  assert.equal(venta.cliente, "ANA RUIZ");
  assert.equal(venta.cliente_documento, "1010");
  assert.equal(venta.titular_nombre, null);
  assert.equal(venta.b2b_usuario_id, undefined, "es venta asistida por personal interno: no se amplía el acceso de aliados");
  assert.equal(bd.llamadasRpc.filter((c) => c.fn === "programa_crear_venta_b2b_atomica").length, 1, "355: numerar + venta + comisión de un programa van en una sola transacción, no la RPC de tarifario/paquetes");
});

test("B2B a NETO: se cobra PVP − comisión, la comisión queda descontada, cliente = el ALIADO (con su documento) y la persona es el titular", async () => {
  const { venta, esperado } = await reservarB2B(programa(), salida(), { modoCompra: "neta" });
  // 355 — comisión de PROGRAMA, no el % general del aliado (ver nota en la prueba de PVP); el fixture base no la configura -> 0.
  const comision = 0;
  assert.equal(venta.modo_compra, "neta");
  assert.equal(venta.comision_estado, "descontada");
  assert.equal(venta.comision_b2b, comision);
  assert.equal(venta.precio_venta, esperado - comision, "el total del contrato es el exigible en NETO");
  assert.equal(venta.cliente, "VIAJES SOL");
  assert.equal(venta.cliente_documento, "900123456");
  assert.equal(venta.cliente_tipo_documento, "NIT");
  assert.equal(venta.titular_nombre, "ANA RUIZ");
  assert.equal(venta.titular_documento, "1010");
  assert.equal(venta.aliado_id, 5);
});

test("NETO: con la regla comisionable del programa configurada, la comisión puede dejar el importe por debajo del costo y la reserva se genera igual (decisión comercial del asesor)", async () => {
  // 355-corrección — la comisión B2B de Programas se calcula sobre la base DEL
  // PROVEEDOR (tarifa de la salida/acomodación elegida), nunca sobre el PVP —
  // así que, a diferencia de antes de la corrección, esta prueba necesita una
  // tarifa de proveedor REAL cargada (`regla_comisionable: true` + `tarifa_doble`)
  // para que haya una base sobre la que aplicar el 90 % de comisión: 100 % de
  // participación sobre un 90 % que paga el proveedor, sobre una tarifa ($1.100)
  // deliberadamente distinta del PVP (demuestra que no se usa el PVP).
  const baseProveedorPorPersona = 1100;
  const { venta, esperado } = await reservarB2B(
    programa({ regla_comisionable: true, regla_comisionable_pct_comision: 90, pct_participacion_b2b: 1 }),
    salida({ tarifa_doble: baseProveedorPorPersona }),
    { aliadoId: 8, modoCompra: "neta" },
  );
  const baseTotal = baseProveedorPorPersona * paxDeAcomodacion("doble"); // 1 habitación doble = 2 pax
  const comision = Math.round(baseTotal * 0.9 * 100) / 100; // USD: redondea al centavo (redondearComisionOrdinaria)
  // Dos caminos de redondeo matemáticamente equivalentes (este test vs. el arnés) pueden
  // diferir en el último bit de un float en JS — se compara con tolerancia de centavo, no
  // con igualdad estricta de bits.
  assert.ok(Math.abs(Number(venta.comision_b2b) - comision) < 0.005, `comision_b2b=${venta.comision_b2b} esperado≈${comision}`);
  assert.ok(Math.abs(Number(venta.precio_venta) - (esperado - comision)) < 0.005, `precio_venta=${venta.precio_venta} esperado≈${esperado - comision}`);
  assert.ok(Number(venta.precio_venta) < 1000 * 2 + 8 * 2, "el exigible quedó por debajo del costo del programa: igual se genera");
});

test("B2B fuera del modo hotel: la venta nace en curso para que la base acepte la comisión y termina 'completo' (sin contratos atascados)", async () => {
  const { venta } = await reservarB2B(programa(), salida(), { modoCompra: "comisionable" });
  assert.equal(venta.financiero_estado, "completo");
});

test("freelance: igual fórmula de programa que agencia (355 — ya no depende del % general del aliado/parámetro de tipo)", async () => {
  const { venta } = await reservarB2B(programa(), salida(), { tipoAsesor: "freelance", aliadoId: 6, agenciaNombre: "", modoCompra: "comisionable" });
  assert.equal(venta.freelance_nombre, "FREELANCE LUNA");
  assert.equal(venta.agencia_nombre, null);
  assert.equal(venta.comision_b2b, 0, "el programa base no configuró regla_comisionable_pct_comision — ni agencia ni freelance tendrían comisión aquí");
});

test("si la base rechaza la comisión del programa, nada queda a medias (sin venta, sin comisión, sin revertir — la transacción nunca llegó a escribir)", async () => {
  // 355 (ronda de atomicidad): numerar + crear la venta + registrar la comisión ya NO
  // son 3 llamadas separadas (donde la 3ª podía fallar dejando la venta ya numerada) —
  // son UNA sola transacción (`programa_crear_venta_b2b_atomica`). Si la base rechaza
  // la comisión, la transacción entera se deshace sola: no hay "contrato a medias" que
  // revertir, así que `revertir_contrato_incompleto` ni se llama.
  const bd = usarBD(conAliados(seed(programa(), [salida()])), {
    ...RPCS,
    programa_crear_venta_b2b_atomica: () => ({ __error: { message: "La comisión no cuadra con la regla." } }),
  });
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const r = await reservarPrograma(entrada({ tipoAsesor: "agencia", aliadoId: 5, modoCompra: "neta", precioConfirmado: esperado, comisionProgramaConfirmada: { importe: 0, pctProveedor: 0, pctParticipacion: 0.5 } }));
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /no cuadra/);
  assert.equal(bd.filas("ventas").length, 0, "la transacción atómica no dejó ninguna venta a medias");
  assert.equal(bd.filas("aliados_b2b").length, 0);
  assert.equal(bd.llamadasRpc.filter((c) => c.fn === "revertir_contrato_incompleto").length, 0, "no hay nada que revertir: nunca se escribió nada");
});

test("terminosB2BPrograma: muestra base, impuesto, % y comisión de cada modalidad SIN crear nada", async () => {
  const bd = usarBD(conAliados(seed(reglaImpuesto("impuesto", 120), [salidaConTarifa("impuesto", 120)])), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const pvp = await terminosB2BPrograma(entrada({ tipoAsesor: "agencia", aliadoId: 5, modoCompra: "comisionable", precioConfirmado: 1 }));
  assert.ok(pvp.ok, pvp.ok ? "" : pvp.error);
  if (!pvp.ok) return;
  // 355-corrección — `terminos.base`/`comision` ya NO salen de `PVP − impuesto`
  // (eso es la base de paquetes/tarifario, otra pata del negocio): salen de la
  // base DEL PROVEEDOR para esta acomodación (`calcularNetoPrograma` sobre la
  // tarifa real de la salida, 1000, modo "impuesto"/120 → base 880 por persona),
  // × 2 pax (1 habitación doble) = 1760 total. `pct` sigue siendo el combinado
  // del PROGRAMA (regla_comisionable_pct_comision=10 × participación default
  // 0,5 = 5 %), no el 10 % general del aliado: lo que se muestra aquí es
  // EXACTAMENTE lo que se registraría en `aliados_b2b` (ya no pueden divergir).
  const baseProveedorPorPersona = calcularNetoPrograma({ tarifa: 1000, modo: "impuesto", valor: 120, pctComision: 10 }).baseComisionable;
  const baseTotal = baseProveedorPorPersona * paxDeAcomodacion("doble");
  const comisionPrograma = Math.round(baseTotal * 0.05 * 100) / 100; // USD: centavo
  assert.deepEqual(
    [pvp.terminos.pvp, pvp.terminos.impuesto, pvp.terminos.base, pvp.terminos.pct, pvp.terminos.pct_origen, pvp.terminos.comision, pvp.terminos.total_exigible, pvp.terminos.aliado_nombre],
    [esperado, 240, baseTotal, 0.05, "aliado", comisionPrograma, esperado, "VIAJES SOL"],
  );
  assert.equal(pvp.comisionPrograma?.importe, comisionPrograma, "la comisión del programa (vista separada, #57 de este lote) coincide con la de términos B2B");
  const neto = await terminosB2BPrograma(entrada({ tipoAsesor: "agencia", aliadoId: 5, modoCompra: "neta", precioConfirmado: 1 }));
  assert.ok(neto.ok);
  if (neto.ok) assert.equal(neto.terminos.total_exigible, esperado - comisionPrograma);
  afirmarSinEscrituras(bd);
  assert.equal(bd.llamadasRpc.filter((c) => c.fn === "registrar_comision_b2b_reserva" || c.fn === "registrar_comision_b2b_programa" || c.fn === "revertir_contrato_incompleto").length, 0);
  const interno = await terminosB2BPrograma(entrada({ precioConfirmado: 1 }));
  assert.equal(interno.ok, false, "una venta interna no tiene términos B2B");
});

// ── Modalidad nueva: neto persistido (CxP) vs recalculado (PVP) ────────────
const nuevaPct = () => reglaImpuesto("pct", 3); // tarifa 1.000, pct 3 %, comisión 10 % → neto recalculado 903

test("neto VIGENTE (persistido == recalculado): se reserva; la CxP sale del neto persistido y el PVP del recalculado", async () => {
  const bd = usarBD(seed(nuevaPct(), [salida({ neto_doble: 903, tarifa_doble: 1000 })]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(bd.filas("cuentas_por_pagar")[0].valor_total, 903 * 2, "CxP = neto persistido × pax");
  assert.equal(bd.filas("ventas")[0].precio_venta, 1129 * 2);
});

test("neto OBSOLETO (USD): se rechaza antes del número y de toda escritura, pidiendo actualizar y recotizar", async () => {
  for (const persistido of [850, 910]) {
    const bd = usarBD(seed(nuevaPct(), [salida({ neto_doble: persistido, tarifa_doble: 1000 })]), RPCS);
    const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
    const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
    assert.equal(r.ok, false, `persistido ${persistido}`);
    if (!r.ok) {
      assert.ok(!("cambioPrecio" in r), "no es un cambio de precio: es una configuración que hay que corregir");
      assert.match(r.error, /Actualiza las tarifas de la salida.*vuelve a cotizar/);
      assert.doesNotMatch(r.error, /\d/, "el usuario (incluido `venta`) no ve netos del proveedor");
    }
    afirmarSinEscrituras(bd);
  }
});

test("neto OBSOLETO (COP, modo impuesto): rechazo sin CxP, contrato, asientos ni número", async () => {
  const prog = programa({
    moneda: "COP", pct_fee_tarjeta: 0.035, asistencia_medica_dia: 4500,
    regla_comisionable: true, regla_comisionable_modalidad_mk: "base_neta_impuestos_al_final",
    regla_comisionable_modo: "impuesto", regla_comisionable_valor: 150_000, regla_comisionable_pct_comision: 10,
  });
  const bd = usarBD(seed(prog, [salida({ tarifa_doble: 2_500_000, neto_doble: 2_250_000 })]), RPCS);
  const r = await reservarPrograma(entrada({ precioConfirmado: 1 }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(!("cambioPrecio" in r) && /no coincide con el recalculado/.test(r.error), "gana el neto obsoleto sobre el cambio de precio");
  afirmarSinEscrituras(bd);
});

test("con niños: un adulto obsoleto bloquea; el niño (sin tarifa de proveedor) no se compara", async () => {
  const mal = usarBD(seed(nuevaPct(), [salida({ neto_doble: 850, tarifa_doble: 1000 })]), RPCS);
  const rm = await reservarPrograma(entrada({ ninos: 1, precioConfirmado: 1 }));
  assert.equal(rm.ok, false);
  afirmarSinEscrituras(mal);

  const bd = usarBD(seed(nuevaPct(), [salida({ neto_doble: 903, tarifa_doble: 1000 })]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 1 });
  const ok = await reservarPrograma(entrada({ ninos: 1, precioConfirmado: esperado }));
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(bd.filas("cuentas_por_pagar")[0].valor_total, 903 * 2 + 700, "CxP = neto persistido × pax + niño");
});

test("actualizar y recotizar: corregida la salida, el mismo intento pasa", async () => {
  const bd = usarBD(seed(nuevaPct(), [salida({ neto_doble: 850, tarifa_doble: 1000 })]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const r1 = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r1.ok, false);
  afirmarSinEscrituras(bd);
  bd.filas("programa_salidas")[0].neto_doble = 903; // el equipo actualiza la salida
  const r2 = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(bd.filas("cuentas_por_pagar")[0].valor_total, 903 * 2);
});

test("fuera de la modalidad nueva no se exige: histórica con regla activa y tarifa reserva con el neto persistido", async () => {
  const prog = programa({ ...nuevaPct(), regla_comisionable_modalidad_mk: "historica" });
  const bd = usarBD(seed(prog, [salida({ neto_doble: 850, tarifa_doble: 1000 })]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 1 }, ninos: 0 });
  const r = await reservarPrograma(entrada({ precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(bd.filas("cuentas_por_pagar")[0].valor_total, 850 * 2);
});

// ── El precio cubre el costo + la asistencia de quienes pagan ──────────────
test("el precio cubre costo y asistencia (con fee que no cuenta como costo): se reserva", async () => {
  const bd = usarBD(seed(programa({ pct_fee_tarjeta: 0.035, asistencia_medica_dia: 4 }), [salida()]), RPCS);
  const esperado = await importeFicha(bd, { salidaId: 11, habs: { doble: 2 }, ninos: 1 });
  const r = await reservarPrograma(entrada({ paxPorAcom: { doble: 2 }, ninos: 1, infantes: 2, precioConfirmado: esperado }));
  assert.equal(r.ok, true, JSON.stringify(r));
});
