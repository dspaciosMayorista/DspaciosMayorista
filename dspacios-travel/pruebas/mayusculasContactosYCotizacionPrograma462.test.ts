// R462-1 / R462-2 — las mayúsculas se aplican SOLO donde el dueño las autorizó (cliente y pasajero)
// y en TODA escritura nueva del titular de una cotización de Programa. Se ejecutan las Server Actions
// REALES contra la BD en memoria del arnés (nada de helpers aislados) y se revisa lo PERSISTIDO.
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { test, describe } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
const { crearContacto, actualizarContacto, cargarContactosMasivo } = await import("../app/(crm)/crm/actions.ts");

const datos = (categoria: string, nombre: string) => ({
  categoria, nombre, tipoDoc: "", documento: "", email: "", telefono: "", ciudad: "", pais: "",
  fechaNacimiento: "", genero: "", origen: "", subcategoria: "", aceptaPublicidad: false, noContactar: false, notas: "",
});
// [categoría, nombre escrito, nombre editado, guardado al crear, guardado al editar]
const CASOS: Array<[string, string, string, string, string]> = [
  ["cliente_final", "  María-José Ñúñez ", "Ana-María O'Connor", "MARÍA-JOSÉ ÑÚÑEZ", "ANA-MARÍA O'CONNOR"],
  ["pasajero", "José Muñoz-Peña", "d'Angelo Núñez", "JOSÉ MUÑOZ-PEÑA", "D'ANGELO NÚÑEZ"],
  // Política universal de nombres (regla del dueño, supera la exclusión de R1): agencias, freelancers y empresas TAMBIÉN se guardan en mayúsculas.
  ["agencia", "  Viajes María-José Ñúñez ", "Agencia O'Connor Muñoz", "VIAJES MARÍA-JOSÉ ÑÚÑEZ", "AGENCIA O'CONNOR MUÑOZ"],
  ["freelance", "María Ñúñez", "José Muñoz-Peña", "MARÍA ÑÚÑEZ", "JOSÉ MUÑOZ-PEÑA"],
  ["empresa", "Hotel d'Ángel S.A.", "Hotel d'Ángel S.A.S", "HOTEL D'ÁNGEL S.A.", "HOTEL D'ÁNGEL S.A.S"],
];

describe("R462 — CRM: mayúsculas para TODA categoría (política universal de nombres)", () => {
  for (const [cat, escrito, editado, alCrear, alEditar] of CASOS) {
    test(`${cat}: crear y editar por las acciones reales`, async () => {
      const bd = usarBD({});
      assert.deepEqual(await crearContacto(datos(cat, escrito)), { ok: true });
      const fila = bd.filas("crm_contactos")[0];
      assert.equal(fila.categoria, cat);
      assert.equal(fila.nombre, alCrear);
      assert.deepEqual(await actualizarContacto(Number(fila.id), datos(cat, editado)), { ok: true });
      assert.equal(bd.filas("crm_contactos")[0].nombre, alEditar);
    });
  }

  test("el alias de categoría se resuelve igual y TODAS se mayusculizan (\"Agencias\" → agencia, \"Cliente\" → cliente_final)", async () => {
    const bd = usarBD({});
    await crearContacto(datos("Agencias", "Mundo Ñandú"));
    await crearContacto(datos("Cliente", "Mundo Ñandú"));
    assert.deepEqual(bd.filas("crm_contactos").map((f) => [f.categoria, f.nombre]), [["agencia", "MUNDO ÑANDÚ"], ["cliente_final", "MUNDO ÑANDÚ"]]);
  });

  test("cambiar la categoría al editar sigue mayusculizando; no reescribe otras filas (histórico intacto)", async () => {
    const bd = usarBD({ crm_contactos: [{ id: 900, categoria: "agencia", nombre: "Histórica Ñ minúscula" }] });
    await crearContacto(datos("agencia", "Otra Agencia Ñ"));
    const id = Number(bd.filas("crm_contactos")[1].id);
    await actualizarContacto(id, datos("cliente_final", "Otra Agencia Ñ"));
    const [historica, editada] = bd.filas("crm_contactos");
    assert.equal(historica.nombre, "Histórica Ñ minúscula", "una fila histórica nunca se reescribe");
    assert.equal(editada.nombre, "OTRA AGENCIA Ñ");
  });

  test("carga masiva (CSV): todas las categorías en mayúsculas", async () => {
    const bd = usarBD({});
    const r = await cargarContactosMasivo([
      { categoria: "cliente_final", nombre: "Ana Muñoz", documento: "1" },
      { categoria: "pasajero", nombre: "Luis d'Ávila", documento: "2" },
      { categoria: "agencia", nombre: "Viajes Ñandú", documento: "3" },
      { categoria: "freelance", nombre: "Pepa Núñez", documento: "4" },
    ]);
    assert.equal(r.insertados, 4);
    assert.deepEqual(bd.filas("crm_contactos").map((f) => f.nombre), ["ANA MUÑOZ", "LUIS D'ÁVILA", "VIAJES ÑANDÚ", "PEPA NÚÑEZ"]);
  });
});
