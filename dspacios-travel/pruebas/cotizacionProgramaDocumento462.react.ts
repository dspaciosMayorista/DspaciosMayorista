/* eslint-disable @typescript-eslint/no-explicit-any -- filas de la BD en memoria del arnés: forma libre */
// R462-2 — el DOCUMENTO público que ve el cliente (/cot/[token]) coincide con lo persistido: mismo nombre en mayúsculas.
// Se guarda la cotización con la Server Action REAL y se renderiza la página REAL leyendo la fila guardada.
import { montarBD, ENTRADA, type Actor } from "./support/cotizacionPrograma462Fixture.ts";
import { describe, test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_SERVICE_ROLE_KEY ??= "clave-de-prueba";
const { guardarCotizacionPrograma } = await import("../app/(dashboard)/dashboard/reservar/actions.ts");
const Pagina = (await import("../app/cot/[token]/page.tsx")).default;
const { renderToStaticMarkup } = await import("react-dom/server");

describe("R462-2 — documento renderizado de la cotización de Programa", () => {
  for (const actor of ["anonimo", "interno", "agencia", "freelance"] as Actor[]) {
    test(`${actor}: el documento muestra el titular en mayúsculas y nunca la forma original`, async () => {
      const bd = montarBD(actor);
      bd.filas("agencias").push({ tenant: "mayorista", razon_social: "D'spacios Travel S.A.S.", nombre_comercial: "D'spacios Travel", nit: "900000000-1", rnt: "12345" });
      const r = await guardarCotizacionPrograma(ENTRADA(actor, "Ana-María", "Muñoz d'Ávila"));
      assert.equal(r.ok, true, r.ok ? "" : r.error);
      const fila = bd.filas("cotizaciones")[0] as Record<string, any>;
      fila.share_token ??= "11111111-aaaa-4aaa-8aaa-111111111111"; // el DEFAULT de la columna lo pone Postgres; el arnés no lo emula
      const el = await Pagina({ params: Promise.resolve({ token: String(fila.share_token) }) });
      const html = renderToStaticMarkup(el as never);
      assert.ok(html.includes("ANA-MARÍA MUÑOZ D&#x27;ÁVILA") || html.includes("ANA-MARÍA MUÑOZ D'ÁVILA"), "el documento debe mostrar el titular en mayúsculas");
      assert.ok(!/Ana-María Muñoz/.test(html), "la forma original nunca debe aparecer");
      assert.equal(fila.cliente, fila.detalle.venta.cliente, "fila y snapshot coinciden con lo renderizado");
    });
  }
});
