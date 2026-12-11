import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { crearBd, tablasBase, fuente, JOINS_ARMADO, PAQUETE_ID, D, type Fila, type Tablas } from "./destinosAereos67Soporte.ts";

// Fix de la BNC (impuesto no comisionable) para los módulos Bloqueo/Sistema (`armado_paquetes.impuesto_tipo = 'tiquete'`):
// antes, `computarReserva` SOLO leía `armado_paquetes.impuesto_fijo` fuera de la oferta #63 (salida en modo COP con TRM),
// ignorando por completo `impuesto_tipo` — un paquete en modo "Valor neto del tiquete" terminaba cobrando/declarando
// la BNC del valor fijo (o $0 si nunca se configuró uno), aunque el tarifario publicado SÍ aplicara `impuesto_tipo = 'tiquete'`.
// Ahora, en modo tiquete, lee la `tarifa_para_empaquetar` del MISMO vuelo (bloqueo negociado o empaquetado de Sistema) que se
// está cotizando — NUNCA la tarifa al proveedor (esa solo alimenta la CxP) — en la moneda de la oferta, por pasajero con silla.
// Ver `lib/reservar/computo.ts` (rama `else if (!esServicios)` del cálculo de `impuestoTotal`).

process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service-role";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://dummy.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon";

let clienteActual: unknown = null;
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => clienteActual } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => clienteActual } });

const { computarReserva } = await import("@/lib/reservar/computo.ts");

const HOTEL = 217;
const CAT = "Estándar";
const REGIMEN = "PAE";
const BLOQUEO_ID = 401;      // fuente(401, D.CARTAGENA) en bloqueosFixture()
const EMPAQUETADO_ID = 1401; // fuente(1401, D.CARTAGENA) en empaquetadosFixture()

function hotel(o: Fila = {}): Fila {
  return {
    id: HOTEL, modelo_tarifario: "persona", nombre: "Hotel Prueba", moneda: "COP",
    edad_infante_min: 0, edad_infante_max: 2, edad_nino_min: 3, edad_nino_max: 12, pax_min: 1, pax_max: 4,
    nino_nota: null, pet_costo_neto: 0, pet_costo_desc: null, pet_nota: null, adults_only: false, pet_friendly: false,
    ...o,
  };
}
function filaPublicada(o: Fila = {}): Fila {
  return {
    paquete_id: PAQUETE_ID, hotel_id: HOTEL, categoria: CAT, regimen: REGIMEN, bloqueo_id: BLOQUEO_ID, empaquetado_id: null, salida_id: null,
    acomodacion: "doble", precio_pvp: 1_680_000, precio_pvp_menor2: null, hotel_nombre: "Hotel Prueba", destino_nombre: "CARTAGENA",
    fecha_ida: null, fecha_regreso: null, moneda: "COP",
    ...o,
  };
}

/** Tablas completas para una cotización de Bloqueo/Sistema: la base de #67 (destinos, bloqueos/empaquetados, armado_*) + hotel/tarifario. */
function tablas(o: {
  paquete?: Fila; hotel?: Fila; publicada?: Fila;
  bloqueoExtra?: Fila; empaquetadoExtra?: Fila;
} = {}): Tablas {
  const base = tablasBase({ check: false, paquete: { destino_id: D.CARTAGENA, impuesto_tipo: "tiquete", impuesto_fijo: 100_000, ...(o.paquete ?? {}) } });
  return {
    ...base,
    bloqueos_vuelo: base.bloqueos_vuelo.map((f) => (f.id === BLOQUEO_ID ? { ...f, tarifa_proveedor: 500_000, tarifa_para_empaquetar: 650_000, ...(o.bloqueoExtra ?? {}) } : f)),
    empaquetados: base.empaquetados.map((f) => (f.id === EMPAQUETADO_ID ? { ...f, tarifa_proveedor: 500_000, tarifa_para_empaquetar: 650_000, ...(o.empaquetadoExtra ?? {}) } : f)),
    hoteles: [hotel(o.hotel)],
    tarifario_resultado_publicable: [filaPublicada(o.publicada)],
    hotel_acomodaciones: [{ hotel_id: HOTEL, acomodacion: "doble", pax_tarifa: 2, pax_max: 4, adt_min: 1, adt_max: 2, chd_min: 0, chd_max: 2, inf_min: 0, inf_max: 2 }],
    armado_servicios: [], servicios_adicionales: [], servicio_temporadas: [], servicio_tarifa_pax: [],
    hotel_blackouts: [], hotel_reglas_descuento: [],
  };
}

function input(over: Record<string, unknown> = {}) {
  return {
    paqueteId: PAQUETE_ID, bloqueoId: null, empaquetadoId: null, salidaId: null, modulo: "bloqueo" as const,
    hotelId: HOTEL, categoria: CAT, regimen: REGIMEN, habitaciones: { doble: 1 }, ninos: 0, ninos2: 0, infantes: 0,
    cliente: { nombres: "Juan", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "123", telefono: "300", email: "a@a.com" },
    tipoAsesor: "interno" as const, asesorInterno: "Asesor", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "",
    aliadoId: null, plazo: "24 horas", servicios: [],
    pasajeros: [
      { nombres: "Juan", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "123", fechaNacimiento: "1990-01-01", nacionalidad: "CO", esInfante: false },
      { nombres: "Ana", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "456", fechaNacimiento: "1992-01-01", nacionalidad: "CO", esInfante: false },
    ],
    ...over,
  };
}

async function cotizar(t: Tablas, over: Record<string, unknown> = {}) {
  const bd = crearBd(t, { joins: JOINS_ARMADO });
  clienteActual = bd.cliente;
  return await computarReserva(bd.cliente as never, input(over) as never);
}
const msg = (r: Awaited<ReturnType<typeof cotizar>>) => (r.ok ? "" : r.error);

describe("computarReserva() · BNC de un Bloqueo negociado (fuera de la oferta #63)", () => {
  test("impuesto_tipo = tiquete: BNC = tarifa_para_empaquetar (650.000) × 2 pax con silla = 1.300.000, NUNCA la tarifa del proveedor (500.000)", async () => {
    const r = await cotizar(tablas(), { bloqueoId: BLOQUEO_ID });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 1_300_000);
  });

  test("impuesto_tipo = fijo: BNC = impuesto_fijo del paquete × 2 pax, sin importar tarifa_para_empaquetar", async () => {
    const r = await cotizar(tablas({ paquete: { impuesto_tipo: "fijo", impuesto_fijo: 100_000 } }), { bloqueoId: BLOQUEO_ID });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 200_000);
  });

  test("USD: impuesto_tipo = tiquete usa tarifa_para_empaquetar en USD, sin conversión (ya está en la moneda de la oferta)", async () => {
    const r = await cotizar(
      tablas({ hotel: { moneda: "USD" }, publicada: { moneda: "USD", precio_pvp: 900 }, bloqueoExtra: { tarifa_para_empaquetar: 325 } }),
      { bloqueoId: BLOQUEO_ID }
    );
    assert.equal(r.ok, true, msg(r));
    if (r.ok) {
      assert.equal(r.data.monedaReserva, "USD");
      assert.equal(r.data.impuestoTotal, 650, "325 USD × 2 pax, sin tocar la TRM");
    }
  });

  test("un menor de 1 año (sin silla) no cambia la BNC: sigue siendo tarifa_para_empaquetar × pax CON silla", async () => {
    const t = tablas();
    // Fila sintética de infante (migración 226): requerida para que `tarifarMenores` acepte un menor de 2 años.
    t.tarifario_resultado_publicable = [...t.tarifario_resultado_publicable, filaPublicada({ acomodacion: "infante", precio_pvp: 0, precio_pvp_menor2: 0 })];
    const r = await cotizar(t, { bloqueoId: BLOQUEO_ID, edadesMenores: [1], cantidadMenores: 1, pasajeros: [] });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) {
      assert.equal(r.data.paxConSilla, 2);
      assert.equal(r.data.numMenoresDeDos, 1);
      assert.equal(r.data.impuestoTotal, 1_300_000, "el menor de 2 años no ocupa silla ni genera BNC");
    }
  });
});

describe("computarReserva() · BNC de un Empaquetado de Sistema (fuera de la oferta #63)", () => {
  test("impuesto_tipo = tiquete: BNC = tarifa_para_empaquetar (650.000) × 2 pax = 1.300.000, NUNCA tarifa_proveedor (500.000)", async () => {
    const r = await cotizar(tablas({ publicada: { bloqueo_id: null, empaquetado_id: EMPAQUETADO_ID } }), { empaquetadoId: EMPAQUETADO_ID });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 1_300_000);
  });

  test("impuesto_tipo = fijo: BNC = impuesto_fijo del paquete × pax, sin importar tarifa_para_empaquetar/tarifa_proveedor", async () => {
    const r = await cotizar(
      tablas({ paquete: { impuesto_tipo: "fijo", impuesto_fijo: 50_000 }, publicada: { bloqueo_id: null, empaquetado_id: EMPAQUETADO_ID } }),
      { empaquetadoId: EMPAQUETADO_ID }
    );
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 100_000);
  });
});

describe("computarReserva() · porción terrestre (sin vuelo): la BNC sigue siendo SIEMPRE el valor fijo", () => {
  test("impuesto_tipo = tiquete configurado pero sin vuelo que leer: se usa impuesto_fijo, igual que publica el generador", async () => {
    const r = await cotizar(
      tablas({ paquete: { tipo: "porcion_terrestre", impuesto_tipo: "tiquete", impuesto_fijo: 75_000, destino_id: D.CARTAGENA }, publicada: { bloqueo_id: null, empaquetado_id: null } }),
      { bloqueoId: null, empaquetadoId: null, modulo: "porcion_terrestre" as const, fechaIda: undefined, fechaRegreso: undefined }
    );
    // Sin fechas/service-role el motor por fechas no corre; el módulo "porción" sin vuelo entra al origen "ninguno"
    // (resolverOrigenVuelo) directo a la rama de impuesto fijo — se comprueba que ESE camino no cambió con el fix.
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 150_000, "75.000 × 2 pax, ignorando impuesto_tipo = tiquete (no hay vuelo)");
  });
});

// ── Error de lectura / fila ausente / cero explícito, al leer impuesto_tipo/impuesto_fijo ──────────────────────────
//
// `armado_paquetes.impuesto_fijo` es `numeric not null default 0`: un $0 configurado a propósito (modo fijo sin BNC,
// o un paquete que nunca necesitó uno) es tan válido como cualquier otro valor y computarReserva() debe seguir
// aceptándolo. Lo que NO puede seguir tratándose igual a "$0 válido" es: (a) un error de lectura real de la consulta
// (RLS, red, timeout), o (b) el paquete no encontrado — antes ambos casos colapsaban en silencio a impuestoFijo=0.
// Para una venta B2B (donde este importe decide la base comisionable/NETO del aliado) eso es un riesgo real: se
// rechaza ANTES de guardar la cotización o generar el contrato. Una venta interna (B2C) conserva el comportamiento
// de siempre.
//
// El wrapper intercepta ÚNICAMENTE `.from("armado_paquetes").select("impuesto_tipo, impuesto_fijo")...maybeSingle()`
// (el `select` específico de esta consulta) — el resto de lecturas de esa misma tabla (ej. el chequeo de destinos
// aéreos, `select("id, destino_id, destinos_aereos_alternativos")`) siguen pasando por la BD real sin tocarse.
function clienteImpuestoControlado(base: ReturnType<typeof crearBd>["cliente"], modo: "error" | "ausente") {
  return {
    ...(base as object),
    from(tabla: string) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const real = (base as any).from(tabla);
      if (tabla !== "armado_paquetes") return real;
      let vistoImpuesto = false;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const wrap: any = {
        select: (c: string) => { vistoImpuesto = typeof c === "string" && c.includes("impuesto_tipo"); real.select(c); return wrap; },
        eq: (c: string, v: unknown) => { real.eq(c, v); return wrap; },
        in: (c: string, v: unknown[]) => { real.in(c, v); return wrap; },
        order: (...a: unknown[]) => { real.order(...a); return wrap; },
        range: (...a: unknown[]) => { real.range(...a); return wrap; },
        maybeSingle: async () => {
          if (vistoImpuesto) return modo === "error" ? { data: null, error: { message: "boom: fallo técnico simulado" } } : { data: null, error: null };
          return real.maybeSingle();
        },
        then: (res: unknown, rej: unknown) => real.then(res, rej),
      };
      return wrap;
    },
  };
}

async function cotizarConAdminControlado(t: Tablas, modo: "error" | "ausente", over: Record<string, unknown> = {}) {
  const bd = crearBd(t, { joins: JOINS_ARMADO });
  clienteActual = clienteImpuestoControlado(bd.cliente, modo);
  return await computarReserva(bd.cliente as never, input(over) as never);
}

const MSG_B2B_NO_VERIFICABLE = /No se pudo verificar la configuración del impuesto \(BNC\)/;

describe("computarReserva() · distingue error de lectura / fila ausente / cero explícito (B2B vs. interno)", () => {
  test("B2B + error de lectura de armado_paquetes: se rechaza ANTES de calcular nada, nunca $0 en silencio", async () => {
    const r = await cotizarConAdminControlado(tablas(), "error", { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_B2B_NO_VERIFICABLE);
  });

  test("B2B + fila ausente (sin error, pero el paquete no se encontró): se rechaza igual, nunca $0 en silencio", async () => {
    const r = await cotizarConAdminControlado(tablas(), "ausente", { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_B2B_NO_VERIFICABLE);
  });

  test("interno (B2C) + error de lectura: conserva el comportamiento de siempre (best-effort a impuestoFijo=0), no se rechaza", async () => {
    const r = await cotizarConAdminControlado(tablas(), "error", { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });

  test("interno (B2C) + fila ausente: conserva el comportamiento de siempre (best-effort a impuestoFijo=0), no se rechaza", async () => {
    const r = await cotizarConAdminControlado(tablas(), "ausente", { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });

  test("B2B + modo fijo con impuesto_fijo = 0 configurado EXPLÍCITAMENTE (fila presente, sin error): sigue siendo válido, nunca se confunde con «ausente»", async () => {
    const r = await cotizar(tablas({ paquete: { impuesto_tipo: "fijo", impuesto_fijo: 0 } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });

  // `exigirBncVerificada`: el carrito B2B (checkout/actions.ts, reservar/actions.ts::convertirCotizacionCarrito) llama
  // computarReserva con `tipoAsesor: "interno"` SIEMPRE (el motor de precio no necesita saber quién compra) pero marca
  // `exigirBncVerificada: true` cuando el contexto B2B real (resuelto por el servidor: `opts.b2b`/`planB2BCot`, NUNCA
  // inferido de `tipoAsesor`) dice que la venta sí es B2B. El candado de lectura debe reaccionar a ESE flag igual que a
  // `tipoAsesor !== "interno"` — si no, el carrito B2B quedaría sin la protección que ya tiene la cotización individual.
  test("carrito B2B (tipoAsesor interno + exigirBncVerificada:true) + error de lectura: se rechaza igual que la cotización individual B2B", async () => {
    const r = await cotizarConAdminControlado(tablas(), "error", { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: true });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_B2B_NO_VERIFICABLE);
  });

  test("carrito B2B (tipoAsesor interno + exigirBncVerificada:true) + fila ausente: se rechaza igual", async () => {
    const r = await cotizarConAdminControlado(tablas(), "ausente", { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: true });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_B2B_NO_VERIFICABLE);
  });

  test("carrito SIN exigirBncVerificada (B2C de verdad, tipoAsesor interno) + error de lectura: NO se rechaza, conserva el best-effort", async () => {
    const r = await cotizarConAdminControlado(tablas(), "error", { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: false });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });
});

// ── Tarifa del VUELO (tarifa_para_empaquetar/valor_tiquete) ausente/inválida/cero explícito, modo tiquete ──────────
//
// `bloqueos_vuelo.tarifa_para_empaquetar` (y `empaquetados`/`salidas_dinamicas` equivalentes) no tienen `not null`
// en todas las variantes reales del dato (un bloqueo cargado sin esa tarifa, o con un valor corrupto, queda en
// NULL o no numérico) — a diferencia de `impuesto_fijo`, que sí es `not null default 0`. En modo tiquete, para
// una venta B2B, esa ausencia/invalidez NUNCA puede colapsar en silencio a BNC $0 (infla la base comisionable del
// aliado); para una venta interna (B2C) se conserva el best-effort de siempre. Un $0 configurado a propósito
// (vuelo con tiquete gratuito, ej. promoción) es un dato válido y debe seguir cotizando igual que cualquier otro.
const MSG_VUELO_NO_VERIFICABLE = /la tarifa para empaquetar del vuelo no está configurada/;

describe("computarReserva() · tarifa del vuelo (BNC modo tiquete): ausente/inválida vs. cero explícito (B2B vs. interno)", () => {
  test("B2B + tarifa_para_empaquetar AUSENTE (NULL): se rechaza ANTES de calcular nada, nunca $0 en silencio", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: null } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("B2B + tarifa_para_empaquetar INVÁLIDA (no numérica): se rechaza igual, nunca $0 en silencio", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: "no-es-un-numero" } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("B2B + tarifa_para_empaquetar NEGATIVA: se rechaza, una tarifa aérea nunca es negativa (nunca se cobra ni se descuenta en silencio)", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: -650_000 } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("B2B + tarifa_para_empaquetar VACÍA (cadena vacía): se rechaza, nunca se confunde con un $0 real", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: "" } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("B2B + tarifa_para_empaquetar de SOLO ESPACIOS: se rechaza igual que una cadena vacía", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: "   " } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("carrito B2B (tipoAsesor interno + exigirBncVerificada:true) + tarifa NEGATIVA: se rechaza igual que la cotización individual B2B", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: -1 } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: true });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("carrito B2B (tipoAsesor interno + exigirBncVerificada:true) + tarifa VACÍA: se rechaza igual", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: "" } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: true });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("carrito B2B (tipoAsesor interno + exigirBncVerificada:true) + tarifa AUSENTE: se rechaza igual que la cotización individual B2B", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: null } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: true });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, MSG_VUELO_NO_VERIFICABLE);
  });

  test("interno (B2C) + tarifa AUSENTE (NULL): conserva el comportamiento de siempre (best-effort a $0), no se rechaza", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: null } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });

  test("interno (B2C) + tarifa INVÁLIDA (no numérica): conserva el best-effort a $0, no se rechaza", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: "no-es-un-numero" } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });

  test("B2B + tarifa_para_empaquetar = 0 configurada EXPLÍCITAMENTE (vuelo con tiquete gratuito): sigue siendo válida, nunca se confunde con «ausente»", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: 0 } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0, "cero explícito preservado: BNC = 0 × 2 pax, no un rechazo");
  });

  test("B2B + tarifa_para_empaquetar = \"0\" (cadena) configurada EXPLÍCITAMENTE: se conserva igual que el 0 numérico, nunca como «ausente»", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: "0" } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "agencia" as const });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0, "\"0\" en cadena es un cero explícito válido, no una cadena vacía");
  });

  test("carrito B2B (exigirBncVerificada:true) + tarifa = 0 configurada EXPLÍCITAMENTE: cotiza normal, BNC = 0", async () => {
    const r = await cotizar(tablas({ bloqueoExtra: { tarifa_para_empaquetar: 0 } }), { bloqueoId: BLOQUEO_ID, tipoAsesor: "interno" as const, exigirBncVerificada: true });
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 0);
  });
});
