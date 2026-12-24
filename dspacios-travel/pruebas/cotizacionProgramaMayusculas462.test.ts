/* eslint-disable @typescript-eslint/no-explicit-any -- filas de la BD en memoria del arnés: forma libre */
// R462-2 — guardarCotizacionPrograma escribe el titular en MAYÚSCULAS en la fila, en el snapshot del documento y en el payload
// (de donde lo leen el alta de personas y la conversión), para los tres actores. Server Action REAL contra la BD en memoria.
import { montarBD, ENTRADA, type Actor } from "./support/cotizacionPrograma462Fixture.ts";
import { test, describe } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
const { guardarCotizacionPrograma } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");

describe("R462-2 — cotización de Programa guardada", () => {
  for (const actor of ["anonimo", "interno", "agencia", "freelance"] as Actor[]) {
    test(`${actor}: fila, snapshot y payload quedan en mayúsculas (tildes, Ñ, apóstrofe, guion)`, async () => {
      const bd = montarBD(actor);
      const r = await guardarCotizacionPrograma(ENTRADA(actor, "  Ana-María ", "Muñoz d'Ávila "));
      assert.equal(r.ok, true, r.ok ? "" : r.error);
      const [fila] = bd.filas("cotizaciones") as Array<Record<string, any>>;
      assert.equal(fila.cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
      assert.equal(fila.detalle.venta.cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
      assert.deepEqual([fila.payload.cliente.nombres, fila.payload.cliente.apellidos], ["ANA-MARÍA", "MUÑOZ D'ÁVILA"]);
      // Lo que NO es un nombre no se toca: contacto y el vínculo B2B.
      assert.equal(fila.payload.cliente.email, "cliente@example.test");
      assert.equal(fila.detalle.venta.cliente_telefono, "3001234567");
      if (actor === "agencia" || actor === "freelance") assert.equal(fila.payload.b2bAsistido.aliado_id, actor === "agencia" ? 501 : 502);
    });
  }

  test("solo nombre (sin apellidos): sin espacios sobrantes", async () => {
    const bd = montarBD("anonimo");
    const r = await guardarCotizacionPrograma(ENTRADA("anonimo", "Ñandú", ""));
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    assert.equal((bd.filas("cotizaciones")[0] as any).cliente, "ÑANDÚ");
  });

  test("una cotización histórica en minúsculas NO se reescribe al guardar otra", async () => {
    const bd = montarBD("interno");
    bd.filas("cotizaciones").push({ id: 700, codigo: "COT-H", cliente: "Ana Muñoz", detalle: { venta: { cliente: "Ana Muñoz" } }, payload: { cliente: { nombres: "Ana", apellidos: "Muñoz" } } });
    await guardarCotizacionPrograma(ENTRADA("interno", "Luis", "Peña", "22222222-2222-4222-8222-222222222222"));
    const h = bd.filas("cotizaciones").find((f) => f.id === 700) as any;
    assert.deepEqual([h.cliente, h.detalle.venta.cliente, h.payload.cliente.nombres], ["Ana Muñoz", "Ana Muñoz", "Ana"]);
  });
});

// ── Conversión: la cotización guardada se convierte en contrato por la Server Action REAL de reserva ──
const { reservarPrograma, terminosB2BPrograma } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");
type F = Record<string, any>;

describe("R462-2 — conversión de la cotización de Programa en contrato", () => {
  for (const actor of ["interno", "agencia", "freelance"] as Actor[]) {
    test(`${actor}: contrato, pasajero y nombre del aliado quedan en mayúsculas (política universal); el vínculo por id y los contactos no cambian`, async () => {
      let cotizacionId = 0;
      // eslint-disable-next-line prefer-const -- se asigna después de definir los RPC que la usan
      let bd!: ReturnType<typeof montarBD>;
      const RPCS = {
        // Emula el RPC atómico: una fila por pasajero con el payload tal cual lo recibe (la transacción real se prueba en Postgres).
        crear_pasajeros_contrato: (a: F) => (a.p_pasajeros as F[]).map((q, orden) => { const f = { id: 9000 + orden, numero_contrato: a.p_numero_contrato, orden, ...q }; bd.filas("contrato_pasajeros").push(f); return { id: f.id, orden }; }),
        congelar_condiciones_contrato: () => "OK", registrar_comision_b2b_reserva: () => 501,
        cotizacion_programa_reclamar: () => ({ estado: "reclamada", cotizado: { precio: 2000000, exigible: 2000000, moneda: "COP" } }),
        cotizacion_programa_completar: () => null, cotizacion_programa_cerrar: () => null, cotizacion_programa_liberar: () => null,
      };
      bd = montarBD(actor, RPCS);
      const g = await guardarCotizacionPrograma(ENTRADA(actor, "Ana-María", "Muñoz d'Ávila"));
      assert.equal(g.ok, true, g.ok ? "" : g.error);
      cotizacionId = g.ok ? g.id : 0;
      const aliado = actor === "agencia" ? { tipoAsesor: "agencia" as const, agenciaNombre: "Viajes d'Ávila S.A.S.", aliadoId: 501 } : actor === "freelance" ? { tipoAsesor: "freelance" as const, freelanceNombre: "José Núñez-Peña", aliadoId: 502 } : { tipoAsesor: "interno" as const };
      const base = {
        programaId: 3, categoriaId: 11, salidaId: 11, fechaIda: "2027-03-15", paxPorAcom: { doble: 1 }, ninos: 0, infantes: 0,
        cliente: { nombres: "ana-maría", apellidos: "muñoz d'ávila", tipoDoc: "CC", numeroDoc: "1010", telefono: "3001234567", email: "" },
        asesorInterno: "Asesor", agenciaNombre: "", agenciaAsesor: "", freelanceNombre: "", plazo: "2027-03-01",
        pasajeros: [{ nombres: "luis ñandú", apellidos: "peña-núñez", tipoDoc: "CC", numeroDoc: "2020", fechaNacimiento: "1990-01-01", nacionalidad: "Colombia", responsableIndex: null }],
        precioConfirmado: 2000000, cotizacionProgramaId: cotizacionId, ...aliado,
        ...(actor === "interno" ? {} : { modoCompra: "comisionable" as const }),
      };
      let entrada: any = base;
      if (actor !== "interno") {
        const previa: any = await terminosB2BPrograma(base as never);
        assert.equal(previa.ok, true, JSON.stringify(previa));
        const cp = previa.comisionPrograma;
        if (cp) entrada = { ...base, comisionProgramaConfirmada: { importe: cp.importe, pctProveedor: cp.pctProveedor, pctParticipacion: cp.pctParticipacion, moneda: "COP" } };
      }
      const r: any = await reservarPrograma(entrada);
      assert.equal(r.ok, true, JSON.stringify(r));
      const venta = bd.filas("ventas")[0] as F;
      assert.equal(venta.cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
      const pas = bd.filas("contrato_pasajeros") as F[];
      assert.ok(pas.length >= 1, "debe haber pasajero");
      for (const p of pas) {
        assert.equal(p.nombre, "LUIS ÑANDÚ PEÑA-NÚÑEZ");
        assert.equal(p.nombres, "LUIS ÑANDÚ");
        assert.equal(p.apellidos, "PEÑA-NÚÑEZ");
      }
      if (actor === "agencia") assert.equal(venta.agencia_nombre, "VIAJES D'ÁVILA S.A.S.", "la agencia se guarda en mayúsculas");
      if (actor === "freelance") assert.equal(venta.freelance_nombre, "JOSÉ NÚÑEZ-PEÑA", "el freelance se guarda en mayúsculas");
      // La cotización guardada no se reescribe en la conversión.
      assert.equal((bd.filas("cotizaciones")[0] as F).cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
    });
  }
});

// ── Contrato manual: titular, nombre completo, columnas estructuradas y manifiesto del vuelo ──
import { usarBD } from "./support/fechaNegocioArnes.ts";
const { crearContrato } = await import("../app/(dashboard)/dashboard/contratos/actions.ts");

describe("R462 — contrato manual: pasajeros en todas las columnas donde se guardan", () => {
  test("ventas.cliente, contrato_pasajeros.(nombre|nombres|apellidos) y el manifiesto de la silla (p_datos_pasajeros) en mayúsculas", async () => {
    let enviado: F = {};
    const bd = usarBD({}, {
      crear_pasajeros_contrato_con_sillas: (a) => {
        enviado = a as F;
        return (a.p_pasajeros as F[]).map((q, orden) => { const f = { id: 7000 + orden, numero_contrato: a.p_numero_contrato, orden, ...q }; bd.filas("contrato_pasajeros").push(f); return { id: f.id, orden }; });
      },
    });
    const r = await crearContrato({
      tipoPaquete: "dinamico" as const, paqueteId: null, bloqueoId: null,
      cliente: "  ana-maría muñoz d'ávila ", clienteDocumento: "CC 1010", clienteTelefono: "300", clienteDireccion: "",
      destino: "CARTAGENA", fechaSalida: "2026-11-01", fechaRegreso: "2026-11-04", fechaEmision: "2026-09-15",
      asistenciaMedica: false, planNombre: "", toursTraslados: "",
      asesorNombre: "Asesor d'Ávila", asesorCargo: "Asesora", asesorCc: "1", asesorTel: "300",
      pasajeros: [{ nombres: "luis ñandú", apellidos: "peña-núñez ", tipoId: "CC", identificacion: "2020", fechaNacimiento: "1990-01-01", responsableIndex: null }],
      hoteles: [{ nombre: "Hotel Sol", categoria: "Estándar", proveedor: "Operador Sol", ciudad: "Cartagena", alimentacion: "PC", acomodacion: "Doble", detalleAcomodacion: "", fechaIngreso: "2026-11-01", fechaSalida: "2026-11-04", costo: 1_000_000 }],
      vuelos: [], items: [{ descripcion: "Paquete Cartagena", adultos: 2, ninos: 0, tarifaAdulto: 1_500_000, tarifaNino: 0 }],
      tipoVenta: "interno" as const,
    } as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    const venta = bd.filas("ventas")[0] as F;
    assert.equal(venta.cliente, "ANA-MARÍA MUÑOZ D'ÁVILA");
    const [p] = bd.filas("contrato_pasajeros") as F[];
    assert.deepEqual([p.nombre, p.nombres, p.apellidos], ["LUIS ÑANDÚ PEÑA-NÚÑEZ", "LUIS ÑANDÚ", "PEÑA-NÚÑEZ"]);
    assert.deepEqual(enviado.p_datos_pasajeros, [{ pasajero_nombres: "LUIS ÑANDÚ", pasajero_apellidos: "PEÑA-NÚÑEZ", tipo_doc: "CC", numero_doc: "2020", nacimiento: "1990-01-01" }]);
    // Política universal: quien firma (asesor) y el proveedor del hotel también se guardan en mayúsculas.
    assert.deepEqual([venta.asesor_firma_nombre, venta.asesor], ["ASESOR D'ÁVILA", "ASESOR D'ÁVILA"]);
    assert.equal((bd.filas("contrato_hoteles")[0] as F).proveedor, "OPERADOR SOL");
  });
});

