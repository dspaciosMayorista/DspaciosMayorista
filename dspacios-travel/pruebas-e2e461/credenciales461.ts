// #461 (corrección Codex, dic-2026 — ronda 4, item 3) — Credenciales sintéticas E2E leídas de variables de entorno
// (`.env.e2e461`, gitignorado), NUNCA escritas en un archivo revisable. Falla con un mensaje claro si falta alguna —
// nunca cae a un valor por defecto silencioso que terminaría siendo una contraseña quemada de todas formas.
function leer(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta ${nombre} — define las credenciales E2E en .env.e2e461 (ver playwright.config.e2e461.ts)`);
  return v;
}

export const CRED = {
  agencia: { email: leer("E2E461_AGENCIA_EMAIL"), password: leer("E2E461_AGENCIA_PASSWORD") },
  freelance: { email: leer("E2E461_FREELANCE_EMAIL"), password: leer("E2E461_FREELANCE_PASSWORD") },
  staff: { email: leer("E2E461_STAFF_EMAIL"), password: leer("E2E461_STAFF_PASSWORD") },
  venta1: { email: leer("E2E461_VENTA1_EMAIL"), password: leer("E2E461_VENTA1_PASSWORD") },
  ventaMinorista: { email: leer("E2E461_VENTA_MINORISTA_EMAIL"), password: leer("E2E461_VENTA_MINORISTA_PASSWORD") },
};
