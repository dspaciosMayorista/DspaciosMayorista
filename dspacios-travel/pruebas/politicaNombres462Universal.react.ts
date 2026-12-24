// PR #462 — POLÍTICA UNIVERSAL DE NOMBRES (regla del dueño): persona, empresa o entidad se GUARDAN en mayúsculas en TODA escritura nueva o edición explícita —incluidos aliados B2B
// (agencias, freelancers, empresas), proveedores y personal interno— y NUNCA se mayusculizan correo, teléfono, documento/NIT, banco, dirección, notas ni ids. Se ejecutan las
// Server Actions REALES contra la BD en memoria del arnés y se revisa lo PERSISTIDO.
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { contactoEnMayusculas, entradaCotizacionEnMayusculas, nombreSiCambia, aMayusculasNombre } from "../lib/texto/mayusculas.ts";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
const RPC_CATALOGO = { puede_escribir_catalogo_global: () => true };
const { crearProveedor, actualizarProveedor, cargarProveedoresMasivo } = await import("../app/(dashboard)/dashboard/producto/proveedores/actions.ts");
const { crearAliado } = await import("../app/(dashboard)/dashboard/aliados/actions.ts");
const { crearAsesor } = await import("../app/(dashboard)/dashboard/configuracion/actions.ts");
const { guardarAgencia } = await import("../app/(dashboard)/dashboard/contabilidad/agencia/actions.ts");
const { guardarEmpleado } = await import("../app/(dashboard)/dashboard/punto-equilibrio/actions.ts");
const { cargarAgenciasB2B } = await import("../app/(crm)/crm/b2b/actions.ts");

describe("helpers de la política universal", () => {
  test("contactoEnMayusculas: un nombre sube; correo, URL y teléfono quedan igual; vacío → null", () => {
    assert.equal(contactoEnMayusculas("  ana-maría muñoz "), "ANA-MARÍA MUÑOZ");
    assert.equal(contactoEnMayusculas("Ana@Example.test"), "Ana@Example.test");
    assert.equal(contactoEnMayusculas("https://x.test/Ana"), "https://x.test/Ana");
    assert.equal(contactoEnMayusculas("+57 300 123 4567"), "+57 300 123 4567");
    assert.equal(contactoEnMayusculas("   "), null);
    assert.equal(contactoEnMayusculas(undefined), null);
  });
  test("nombreSiCambia: sin cambio no toca el histórico; con cambio sube", () => {
    assert.equal(nombreSiCambia("Viajes Sol", "Viajes Sol"), "Viajes Sol");
    assert.equal(nombreSiCambia("Viajes Sol", undefined), "Viajes Sol");
    assert.equal(nombreSiCambia("Viajes Sol", " viajes luna "), "VIAJES LUNA");
  });
  test("entradaCotizacionEnMayusculas: titular, asesor y aliados suben; el resto queda como vino", () => {
    const r = entradaCotizacionEnMayusculas({ cliente: { nombres: "ana", apellidos: "ñ", numeroDoc: "9x", email: "A@b.co" }, asesorInterno: "luis", agenciaNombre: "d'ávila", freelanceNombre: "", observaciones: "nota en minúscula" } as never) as Record<string, unknown>;
    assert.deepEqual(r.cliente, { nombres: "ANA", apellidos: "Ñ", numeroDoc: "9x", email: "A@b.co" });
    assert.deepEqual([r.asesorInterno, r.agenciaNombre, r.freelanceNombre, r.observaciones], ["LUIS", "D'ÁVILA", "", "nota en minúscula"]);
  });
  test("aMayusculasNombre conserva tildes, Ñ, guion y apóstrofe", () => {
    assert.equal(aMayusculasNombre("  ñandú o'brien-núñez d'ávila "), "ÑANDÚ O'BRIEN-NÚÑEZ D'ÁVILA");
  });
});

describe("proveedores (empresas)", () => {
  const entrada = (nombre: string) => ({ tipo: "servicios" as const, nombre, razonSocial: "operador sol s.a.s.", nit: "900123456-7", ciudad: "Cartagena", contacto: "luis núñez", banco: "Banco Prueba", tipoCuenta: "ahorros", numeroCuenta: "000111", politicaReservas: "texto libre en minúscula", voucherContacto: "voucher@Example.test", aplicaRetencion: false, pctRetencion: 0, clasificacion: "costo" as const });
  test("crear y actualizar: nombre, razón social y persona de contacto en mayúsculas; NIT, ciudad, banco, política y correo intactos", async () => {
    const guardados: Record<string, unknown>[] = [];
    usarBD({}, { ...RPC_CATALOGO, guardar_proveedor: (a) => { guardados.push(a.p_proveedor as Record<string, unknown>); return 1; } });
    assert.deepEqual(await crearProveedor(entrada("operador sol")), { ok: true });
    assert.deepEqual(await actualizarProveedor(1, { ...entrada("operador sol ñ"), contacto: "contacto@Example.test" }), { ok: true });
    const [a, b] = guardados;
    assert.deepEqual([a.nombre, a.razon_social, a.contacto], ["OPERADOR SOL", "OPERADOR SOL S.A.S.", "LUIS NÚÑEZ"]);
    assert.deepEqual([a.nit, a.ciudad, a.banco, a.politica_reservas, a.voucher_contacto], ["900123456-7", "Cartagena", "Banco Prueba", "texto libre en minúscula", "voucher@Example.test"]);
    assert.deepEqual([b.nombre, b.contacto], ["OPERADOR SOL Ñ", "contacto@Example.test"]);
  });
  test("carga masiva (CSV)", async () => {
    const guardados: Record<string, unknown>[] = [];
    usarBD({}, { ...RPC_CATALOGO, guardar_proveedor: (a) => { guardados.push(a.p_proveedor as Record<string, unknown>); return 1; } });
    const r = await cargarProveedoresMasivo([{ nombre: "hotel d'ángel s.a.", tipo: "hotelero", razon_social: "hotel d'ángel sas", nit: "1", contacto: "3001234567" }]);
    assert.equal(r.insertados, 1, JSON.stringify(r));
    assert.deepEqual([guardados[0].nombre, guardados[0].razon_social, guardados[0].contacto, guardados[0].nit], ["HOTEL D'ÁNGEL S.A.", "HOTEL D'ÁNGEL SAS", "3001234567", "1"]);
  });
});

describe("aliados B2B, personal interno y agencia propia", () => {
  test("crearAliado (agencia / freelance): nombre y persona de contacto en mayúsculas; NIT, correo, teléfono, banco y dirección intactos", async () => {
    const bd = usarBD({}, RPC_CATALOGO);
    const base = { nit: "900", tipoDocumento: "NIT", direccion: "Calle 1 # 2", contacto: "luis núñez", email: "Ventas@Agencia.test", telefono: "3001234567", pctComision: 0.1, aplicaRetencion: false, pctRetencion: 0, banco: "Banco Prueba", tipoCuenta: "ahorros", numeroCuenta: "123" };
    assert.deepEqual(await crearAliado({ ...base, nombre: "  viajes d'ávila s.a.s. ", tipo: "agencia" } as never), { ok: true });
    assert.deepEqual(await crearAliado({ ...base, nombre: "josé núñez-peña", tipo: "freelance", nit: "1001", tipoDocumento: "CC" } as never), { ok: true });
    const [a, f] = bd.filas("aliados");
    assert.deepEqual([a.nombre, a.contacto, a.email, a.telefono, a.banco, a.direccion, a.nit], ["VIAJES D'ÁVILA S.A.S.", "LUIS NÚÑEZ", "Ventas@Agencia.test", "3001234567", "Banco Prueba", "Calle 1 # 2", "900"]);
    assert.equal(f.nombre, "JOSÉ NÚÑEZ-PEÑA");
  });
  test("cargarAgenciasB2B (CSV): ficha del catálogo y contacto del CRM en mayúsculas; correo y teléfono intactos", async () => {
    const bd = usarBD({ usuarios: [{ id: "u-arnes", email: "arnes@dspacios.test", rol: "superadmin", activo: true, tenant: "mayorista", nombre: "Arnés" }] }, RPC_CATALOGO);
    const r = await cargarAgenciasB2B([{ nombre: "viajes ñandú s.a.s.", tipo: "agencia", nit: "900", email: "a@Agencia.test", telefono: "3001234567", ciudad: "Cali" }]);
    assert.equal(r.insertados, 1, JSON.stringify(r));
    assert.equal(bd.filas("aliados")[0].nombre, "VIAJES ÑANDÚ S.A.S.");
    const c = bd.filas("crm_contactos")[0];
    assert.deepEqual([c.nombre, c.categoria, c.email, c.telefono, c.ciudad], ["VIAJES ÑANDÚ S.A.S.", "agencia", "a@Agencia.test", "3001234567", "Cali"]);
  });
  test("crearAsesor y guardarEmpleado (personal interno)", async () => {
    const bd = usarBD({}, RPC_CATALOGO);
    assert.deepEqual(await crearAsesor({ nombre: " luis núñez ", email: "Luis@Dspacios.test", pctComisionBase: 0.1, metaMensual: 1 }), { ok: true });
    assert.deepEqual([bd.filas("asesores")[0].nombre, bd.filas("asesores")[0].email], ["LUIS NÚÑEZ", "Luis@Dspacios.test"]);
    assert.deepEqual(await guardarEmpleado({ nombre: "maría ñúñez", tipo: "empleado", salario: 1, auxilio: false, riesgo: "I", declarante: false }), { ok: true });
    assert.equal(bd.filas("pe_empleados")[0].nombre, "MARÍA ÑÚÑEZ");
  });
  test("guardarAgencia (identidad fiscal propia): razón social, nombre comercial y representante en mayúsculas; NIT, RNT, correo y cuenta intactos", async () => {
    const bd = usarBD({}, RPC_CATALOGO);
    assert.deepEqual(await guardarAgencia({ razon_social: "d'spacios travel sas", nombre_comercial: "d'spacios travel", representante_legal: "otoniel villada", nit: "902", rnt: "123", correo: "Contacto@D.test", numero_cuenta: "55", factura_electronica: false }), { ok: true });
    const f = bd.filas("agencias")[0];
    assert.deepEqual([f.razon_social, f.nombre_comercial, f.representante_legal, f.nit, f.rnt, f.correo, f.numero_cuenta], ["D'SPACIOS TRAVEL SAS", "D'SPACIOS TRAVEL", "OTONIEL VILLADA", "902", "123", "Contacto@D.test", "55"]);
  });
});
