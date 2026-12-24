/* eslint-disable @typescript-eslint/no-explicit-any -- filas de la BD en memoria del arnés: forma libre */
// R462 — last two universal-name write boundaries: the CMS testimonial author and the CRM e-mail sender display name (real Server Actions on the in-memory harness).
import { usarBD } from "./support/fechaNegocioArnes.ts";
import { describe, test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
type F = Record<string, any>;
const YO: F = { id: "u-arnes", nombre: "Admin", email: "arnes@dspacios.test", rol: "superadmin", tenant: "mayorista", activo: true, aliado_id: null, acceso_legacy_nombre: false };

const { crearTestimonio, actualizarTestimonio, toggleActivoTestimonio } = await import("../app/cms/actions.ts");
const { guardarEmailConfig } = await import("../app/(crm)/crm/actions.ts");

const TESTIMONIO = { nombre: "  María-José Ñúñez d'Ávila ", ubicacion: "Medellín, Antioquia", rating: 4, comentario: "Excelente servicio; Hotel Sol en Cartagena. Contacto: maria@example.test 3001234567", imagen_url: "https://cdn.example.test/Foto.JPG", orden: 2, activo: true };

describe("R462 — CMS: autor del testimonio", () => {
  test("crear: el nombre del autor se guarda en mayúsculas (con tildes y ñ); ciudad, comentario, URL y orden quedan como se escribieron", async () => {
    const bd = usarBD({ usuarios: [YO], web_testimonios: [] });
    const r = await crearTestimonio(TESTIMONIO as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    const f = bd.filas("web_testimonios")[0];
    assert.equal(f.nombre, "MARÍA-JOSÉ ÑÚÑEZ D'ÁVILA");
    assert.deepEqual([f.ubicacion, f.comentario, f.imagen_url, f.rating, f.orden, f.activo], ["Medellín, Antioquia", TESTIMONIO.comentario, "https://cdn.example.test/Foto.JPG", 4, 2, true]);
  });

  test("guardar (explícito): actualiza el nombre en mayúsculas sin tocar los demás campos; el alta de activo no reescribe el nombre; un registro histórico en minúsculas no se modifica", async () => {
    const historico = { id: 9, nombre: "Pedro Gómez", ubicacion: "Cali", rating: 5, comentario: "ok", imagen_url: null, orden: 1, activo: false };
    const bd = usarBD({ usuarios: [YO], web_testimonios: [{ ...historico }, { id: 10, nombre: "Ana Ríos", ubicacion: null, rating: 5, comentario: "bien", imagen_url: null, orden: 3, activo: true }] });
    const t = await toggleActivoTestimonio(9, true);
    assert.equal(t.ok, true);
    assert.equal(bd.filas("web_testimonios").find((x) => x.id === 9)!.nombre, "Pedro Gómez", "cambiar «activo» no reescribe el histórico");
    assert.equal(bd.filas("web_testimonios").find((x) => x.id === 10)!.nombre, "Ana Ríos", "otra fila intacta");
    const r = await actualizarTestimonio(9, { ...TESTIMONIO, nombre: "pedro gómez peña" } as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    const f = bd.filas("web_testimonios").find((x) => x.id === 9)!;
    assert.equal(f.nombre, "PEDRO GÓMEZ PEÑA");
    assert.equal(f.comentario, TESTIMONIO.comentario);
    assert.equal(bd.filas("web_testimonios").find((x) => x.id === 10)!.nombre, "Ana Ríos", "otra fila sigue intacta");
  });

  test("el nombre sigue siendo obligatorio", async () => {
    usarBD({ usuarios: [YO], web_testimonios: [] });
    const r = await crearTestimonio({ ...TESTIMONIO, nombre: "   " } as never);
    assert.equal(r.ok, false);
  });
});

describe("R462 — CRM: nombre del remitente del correo", () => {
  const ENTRADA = { proveedor: "resend", remitenteEmail: "Ventas@DspaciosTravel.com", remitenteNombre: " d'spacios travel · equipo Ñandú ", responderA: "Reply.To@Example.test", apiKey: "re_AbC123_xYz", firmaHtml: "<p style=\"color:#1D7C9A\">Saludos,<br/>María — <a href=\"https://Ejemplo.test/Contacto\">sitio</a> 3001234567</p>", activo: true };

  test("el nombre visible del remitente va en mayúsculas; correo, responder a, API key y firma HTML quedan exactamente como se escribieron", async () => {
    const bd = usarBD({ usuarios: [YO], crm_email_config: [] });
    const r = await guardarEmailConfig(ENTRADA as never);
    assert.equal(r.ok, true, JSON.stringify(r));
    const f = bd.filas("crm_email_config")[0];
    assert.equal(f.remitente_nombre, "D'SPACIOS TRAVEL · EQUIPO ÑANDÚ");
    assert.deepEqual([f.remitente_email, f.responder_a, f.api_key, f.firma_html, f.proveedor, f.activo], ["Ventas@DspaciosTravel.com", "Reply.To@Example.test", "re_AbC123_xYz", ENTRADA.firmaHtml, "resend", true]);
  });

  test("un nombre vacío se guarda como nulo (no se inventa texto)", async () => {
    const bd = usarBD({ usuarios: [YO], crm_email_config: [] });
    const r = await guardarEmailConfig({ ...ENTRADA, remitenteNombre: "   " } as never);
    assert.equal(r.ok, true);
    assert.equal(bd.filas("crm_email_config")[0].remitente_nombre, null);
  });

  test("un rol sin permiso no escribe nada", async () => {
    const bd = usarBD({ usuarios: [{ ...YO, rol: "venta" }], crm_email_config: [] });
    const r = await guardarEmailConfig(ENTRADA as never);
    assert.equal(r.ok, false);
    assert.equal(bd.filas("crm_email_config").length, 0);
  });
});
