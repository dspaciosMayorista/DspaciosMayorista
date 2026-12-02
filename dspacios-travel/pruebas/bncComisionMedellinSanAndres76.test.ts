// Reproducción del caso real reportado por el dueño: paquete 76, checkout B2B asistido, bloqueo negociado
// MEDELLÍN → SAN ANDRÉS del 14 al 17 de enero de 2027. Para una habitación doble de 2 adultos, la BNC
// (impuesto no comisionable) debe ser 2 × `tarifa_para_empaquetar` del bloqueo elegido — NUNCA la tarifa al
// proveedor (esa solo alimenta la CxP) — y la comisión del 11 % del aliado debe calcularse sobre PVP − BNC.
//
// Este archivo NO reimplementa el cálculo: encadena los DOS motores reales que ya corrigió el hotfix de la
// BNC, con los valores de este caso, para verificar que la cadena completa (computarReserva → construirPlanB2B)
// produce los números esperados. Por motor:
//  1. `computarReserva()` (lib/reservar/computo.ts): da el PVP y la BNC (impuestoTotal) de la cotización
//     individual/cotización asistida fuera de la oferta #63 — ya probado aisladamente en
//     pruebas/impuestoBncTiqueteBloqueoEmpaquetado.test.ts (fixture de Cartagena, mismos números). Aquí se
//     repite con la ruta/fechas del caso real y se encadena con el paso 2, que esos otros archivos no cubren.
//  2. `construirPlanB2B()` (lib/cotizacion/asistidaB2B.ts): el checkout B2B ASISTIDO congela aliado/PVP/BNC/
//     base/comisión con ESTE PVP y ESTA BNC — nunca recalculados aparte.
//
// Controles preservados (no deben verse afectados por el hotfix):
//  - Impuesto fijo (`impuesto_tipo = 'fijo'`): sigue ignorando `tarifa_para_empaquetar` por completo.
//  - Niño con silla / infante sin silla: solo el niño (con silla) multiplica la BNC; el infante nunca la toca.
//  - Oferta #63 (salida en modo COP con TRM): motor completamente aparte (impuestoPorPersona63 con su propia
//    huella de precio/vuelo/TRM) — no se reproduce aquí; verificado por separado en
//    pruebas/salidaVinculada63Computo.test.ts y pruebas/salidaVinculada63Wiring.test.ts (ambos en verde).
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { crearBd, tablasBase, fuente, JOINS_ARMADO, PAQUETE_ID, D, type Fila, type Tablas } from "./destinosAereos67Soporte.ts";

process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service-role";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://dummy.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon";

let clienteActual: unknown = null;
mock.module("@/lib/supabase/server", { namedExports: { createClient: async () => clienteActual } });
mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => clienteActual } });

const { computarReserva } = await import("@/lib/reservar/computo.ts");
const { construirPlanB2B } = await import("@/lib/cotizacion/asistidaB2B.ts");

const HOTEL = 217;
const CAT = "Estándar";
const REGIMEN = "PAE";
const BLOQUEO_ID = 401; // fuente(401, D.CARTAGENA) en bloqueosFixture(); solo el destino es cosmético — la ruta real se sobrescribe abajo.

// Caso real: bloqueo negociado Medellín (MDE) → San Andrés (ADZ), 14→17 de enero de 2027.
const TARIFA_PARA_EMPAQUETAR = 650_000; // BNC por pax con silla — la publica el tarifario, nunca la CxP.
const TARIFA_PROVEEDOR = 500_000; // Costo neto al proveedor — SOLO alimenta la CxP; nunca debe aparecer en la BNC.
const PCT_COMISION_ALIADO = 0.11; // 11 %, instrucción del dueño.

function hotel(o: Fila = {}): Fila {
  return {
    id: HOTEL, modelo_tarifario: "persona", nombre: "Hotel San Andrés Demo", moneda: "COP",
    edad_infante_min: 0, edad_infante_max: 2, edad_nino_min: 3, edad_nino_max: 12, pax_min: 1, pax_max: 4,
    nino_nota: null, pet_costo_neto: 0, pet_costo_desc: null, pet_nota: null, adults_only: false, pet_friendly: false,
    ...o,
  };
}
function filaPublicada(o: Fila = {}): Fila {
  return {
    paquete_id: PAQUETE_ID, hotel_id: HOTEL, categoria: CAT, regimen: REGIMEN, bloqueo_id: BLOQUEO_ID, empaquetado_id: null, salida_id: null,
    acomodacion: "doble", precio_pvp: 1_680_000, precio_pvp_menor2: null, hotel_nombre: "Hotel San Andrés Demo", destino_nombre: "SAN ANDRÉS",
    // null (no las fechas reales): igual que impuestoBncTiqueteBloqueoEmpaquetado.test.ts — con fechas aquí,
    // `computarReserva` activa la rama `conServiceRole` (verificación de vigencia por identidad, #1, un fix
    // DISTINTO al de la BNC) y exige fixtures de `hotel_temporadas`/`tarifa_hotel` que este archivo no monta
    // a propósito: no es parte de lo que este archivo reproduce. Las fechas reales del caso (14→17 ene 2027)
    // SÍ viven en el bloqueo (abajo), que es de donde `meta.fecha_ida/fecha_regreso` las toma para este camino.
    fecha_ida: null, fecha_regreso: null, moneda: "COP",
    ...o,
  };
}

function tablas(o: { paquete?: Fila; publicada?: Fila[]; bloqueoExtra?: Fila } = {}): Tablas {
  const base = tablasBase({ check: false, paquete: { destino_id: D.CARTAGENA, impuesto_tipo: "tiquete", impuesto_fijo: 100_000, ...(o.paquete ?? {}) } });
  return {
    ...base,
    bloqueos_vuelo: base.bloqueos_vuelo.map((f) =>
      f.id === BLOQUEO_ID
        ? { ...f, ruta: "MDE-ADZ", fecha_ida: "2027-01-14", fecha_regreso: "2027-01-17", tarifa_proveedor: TARIFA_PROVEEDOR, tarifa_para_empaquetar: TARIFA_PARA_EMPAQUETAR, ...(o.bloqueoExtra ?? {}) }
        : f),
    hoteles: [hotel()],
    tarifario_resultado_publicable: o.publicada ?? [filaPublicada()],
    hotel_acomodaciones: [{ hotel_id: HOTEL, acomodacion: "doble", pax_tarifa: 2, pax_max: 4, adt_min: 1, adt_max: 2, chd_min: 0, chd_max: 2, inf_min: 0, inf_max: 2 }],
    armado_servicios: [], servicios_adicionales: [], servicio_temporadas: [], servicio_tarifa_pax: [],
    hotel_blackouts: [], hotel_reglas_descuento: [],
  };
}

function input(over: Record<string, unknown> = {}) {
  return {
    paqueteId: PAQUETE_ID, bloqueoId: BLOQUEO_ID, empaquetadoId: null, salidaId: null, modulo: "bloqueo" as const,
    hotelId: HOTEL, categoria: CAT, regimen: REGIMEN, habitaciones: { doble: 1 }, ninos: 0, ninos2: 0, infantes: 0,
    cliente: { nombres: "Juan", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "123", telefono: "300", email: "a@a.com" },
    tipoAsesor: "agencia" as const, asesorInterno: "", agenciaNombre: "Agencia Demo", agenciaAsesor: "Asesor Demo", freelanceNombre: "",
    aliadoId: 9, plazo: "24 horas", servicios: [],
    pasajeros: [
      { nombres: "Juan", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "123", fechaNacimiento: "1990-01-01", nacionalidad: "CO", esInfante: false },
      { nombres: "Ana", apellidos: "Pérez", tipoDoc: "CC", numeroDoc: "456", fechaNacimiento: "1992-01-01", nacionalidad: "CO", esInfante: false },
    ],
    exigirBncVerificada: true, // checkout B2B asistido: el llamador ya resolvió el contexto B2B real.
    ...over,
  };
}

async function cotizar(t: Tablas, over: Record<string, unknown> = {}) {
  const bd = crearBd(t, { joins: JOINS_ARMADO });
  clienteActual = bd.cliente;
  return await computarReserva(bd.cliente as never, input(over) as never);
}
const msg = (r: Awaited<ReturnType<typeof cotizar>>) => (r.ok ? "" : r.error);

describe("Paquete 76 · bloqueo MDE→ADZ (14-17 ene 2027) · doble 2 adultos · checkout B2B asistido", () => {
  test("BNC = 2 × tarifa_para_empaquetar (650.000) = 1.300.000, NUNCA la tarifa al proveedor (500.000)", async () => {
    const r = await cotizar(tablas());
    assert.equal(r.ok, true, msg(r));
    if (!r.ok) return;
    assert.equal(r.data.paxConSilla, 2, "2 adultos, sin niños ni infantes");
    assert.equal(r.data.impuestoTotal, 2 * TARIFA_PARA_EMPAQUETAR, "BNC = 2 pax con silla × tarifa_para_empaquetar");
    assert.notEqual(r.data.impuestoTotal, 2 * TARIFA_PROVEEDOR, "la tarifa al proveedor NUNCA debe filtrarse a la BNC");
  });

  test("comisión del 11 % del aliado se calcula sobre PVP − BNC (modo comisionable: el total exigible sigue siendo el PVP)", async () => {
    const r = await cotizar(tablas());
    assert.equal(r.ok, true, msg(r));
    if (!r.ok) return;
    const { precioVenta: pvp, impuestoTotal: bnc } = r.data;

    const plan = construirPlanB2B({
      aliado: { id: 9, nombre: "Agencia Demo", tipo: "agencia", pctAliado: PCT_COMISION_ALIADO },
      pct: PCT_COMISION_ALIADO, pctOrigen: "aliado", modo: "comisionable", moneda: "COP",
      lineas: [{ clave: "doble", pvp, impuesto: bnc }],
      actor: { id: "u-1", email: "asesor@dspacios.test", rol: "administracion" },
      congeladoEn: "2026-12-02T00:00:00.000Z",
    });
    assert.equal(plan.ok, true, plan.ok ? "" : plan.error);
    if (!plan.ok) return;

    const baseEsperada = pvp - bnc;
    const comisionEsperada = Math.round(baseEsperada * PCT_COMISION_ALIADO);
    assert.equal(plan.plan.pvp, pvp);
    assert.equal(plan.plan.impuesto, bnc);
    assert.equal(plan.plan.base, baseEsperada, "base comisionable = PVP − BNC, nunca PVP completo");
    assert.equal(plan.plan.comision, comisionEsperada, "comisión = (PVP − BNC) × 11 %, redondeada al peso");
    assert.equal(plan.plan.total_exigible, pvp, "modo comisionable: el aliado sigue exigiendo el PVP completo (la comisión no se descuenta)");
  });

  test("modo NETO: el total exigible al aliado es PVP − comisión (la comisión sigue calculada sobre PVP − BNC)", async () => {
    const r = await cotizar(tablas());
    assert.equal(r.ok, true, msg(r));
    if (!r.ok) return;
    const { precioVenta: pvp, impuestoTotal: bnc } = r.data;

    const plan = construirPlanB2B({
      aliado: { id: 9, nombre: "Agencia Demo", tipo: "agencia", pctAliado: PCT_COMISION_ALIADO },
      pct: PCT_COMISION_ALIADO, pctOrigen: "aliado", modo: "neta", moneda: "COP",
      lineas: [{ clave: "doble", pvp, impuesto: bnc }],
      actor: { id: "u-1", email: "asesor@dspacios.test", rol: "administracion" },
      congeladoEn: "2026-12-02T00:00:00.000Z",
    });
    assert.equal(plan.ok, true, plan.ok ? "" : plan.error);
    if (!plan.ok) return;

    const comisionEsperada = Math.round((pvp - bnc) * PCT_COMISION_ALIADO);
    assert.equal(plan.plan.comision, comisionEsperada);
    assert.equal(plan.plan.total_exigible, pvp - comisionEsperada, "modo neta: NETO exigible = PVP − comisión");
  });

  test("control preservado — impuesto_tipo = fijo: la BNC ignora por completo tarifa_para_empaquetar/tarifa_proveedor", async () => {
    const r = await cotizar(tablas({ paquete: { impuesto_tipo: "fijo", impuesto_fijo: 120_000 } }));
    assert.equal(r.ok, true, msg(r));
    if (r.ok) assert.equal(r.data.impuestoTotal, 2 * 120_000, "modo fijo: BNC = impuesto_fijo × pax con silla, sin importar el vuelo");
  });

  test("control preservado — niño CON silla (5 años) multiplica la BNC; infante SIN silla (1 año) nunca la toca", async () => {
    const t = tablas({
      publicada: [
        filaPublicada(),
        filaPublicada({ acomodacion: "nino", precio_pvp: 900_000, precio_pvp_menor2: null }),
        filaPublicada({ acomodacion: "infante", precio_pvp: 0, precio_pvp_menor2: 0 }),
      ],
    });
    // pasajeros: [] — igual que el sub-test "un menor de 1 año" de impuestoBncTiqueteBloqueoEmpaquetado.test.ts:
    // con la lista de pasajeros vacía, la validación edad-vs-acomodación confía en `edadesMenores`/`cantidadMenores`
    // (y en `ninos`/`infantes` para la composición de la habitación), en vez de cruzar edades contra un arreglo de
    // pasajeros que aquí no es el objeto de esta prueba.
    const r = await cotizar(t, { edadesMenores: [5, 1], cantidadMenores: 2, ninos: 1, infantes: 1, pasajeros: [] });
    assert.equal(r.ok, true, msg(r));
    if (!r.ok) return;
    assert.equal(r.data.paxConSilla, 3, "2 adultos + el niño con silla; el infante NUNCA ocupa silla");
    assert.equal(r.data.numMenoresDeDos, 1, "el infante de 1 año se identifica como menor de 2 años (sin silla)");
    assert.equal(r.data.impuestoTotal, 3 * TARIFA_PARA_EMPAQUETAR, "BNC = 3 pax con silla (nunca 4): el niño sí la multiplica, el infante nunca");
  });
});
