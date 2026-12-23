// #461 (corrección Codex, dic-2026 — ronda 4) — Verificación de identidad REAL (PostgREST, servicio-rol) para las
// pruebas E2E: nunca se busca una fila en una lista y se omite la comprobación si no aparece — se resuelve por su
// identidad exacta (share_token → id) y, si no existe, la prueba FALLA (nunca una rama "si existe... si no, aviso").
import type { Locator } from "@playwright/test";
import { expect } from "@playwright/test";
// R23-1 (auditoría de seguridad de pruebas): la URL/clave YA NO se leen de `.env.local` ni de `process.env`
// directo — vienen EXCLUSIVAMENTE de `obtenerDestinoE2E461()`, que valida la lista de permitidos exacta y la
// identidad en vivo del entorno desechable antes de que este archivo pueda construir ninguna petición.
import { obtenerDestinoE2E461 } from "../pruebas/support/destinoE2E461.mjs";

export async function restGet<T>(path: string): Promise<T> {
  const { url, serviceKey } = await obtenerDestinoE2E461();
  const r = await fetch(`${url}${path}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } });
  if (!r.ok) throw new Error(`PostgREST ${r.status} en ${path}: ${await r.text()}`);
  return (await r.json()) as T;
}

/** Resuelve una cotización por su share_token (la identidad real de la URL pública /cot/<token>) — nunca por nombre/lista. */
export async function cotizacionPorToken(token: string): Promise<{ id: number; aliado_id: number | null; creado_por: string | null }> {
  const filas = await restGet<Array<{ id: number; aliado_id: number | null; creado_por: string | null }>>(
    `/rest/v1/cotizaciones?share_token=eq.${token}&select=id,aliado_id,creado_por`,
  );
  if (filas.length !== 1) throw new Error(`se esperaba exactamente 1 cotización con share_token=${token}, se encontraron ${filas.length} — la cotización recién guardada DEBE existir`);
  return filas[0];
}

export async function usuarioPorEmail(email: string): Promise<{ id: string; aliado_id: number | null }> {
  const filas = await restGet<Array<{ id: string; aliado_id: number | null }>>(`/rest/v1/usuarios?email=eq.${email}&select=id,aliado_id`);
  if (filas.length !== 1) throw new Error(`se esperaba exactamente 1 usuario ${email}, se encontraron ${filas.length}`);
  return filas[0];
}

export async function solicitudesDeContrato(cotizacionId: number) {
  return restGet<Array<{ id: number; estado: string; mensaje: string | null; solicitante_id: string; aliado_id: number | null }>>(
    `/rest/v1/cotizacion_solicitudes_contrato?cotizacion_id=eq.${cotizacionId}&select=id,estado,mensaje,solicitante_id,aliado_id`,
  );
}

export async function interesesAnonimos(cotizacionId: number) {
  return restGet<Array<{ id: number }>>(`/rest/v1/cotizacion_programa_intereses?cotizacion_id=eq.${cotizacionId}&select=id`);
}

/** `$ 4.124.000` (COP) y `USD $1,234.56` (centavos) — usa el signo menos unicode (−) que usan TerminosB2B*.tsx, no el guion ASCII. */
export function parseMonto(texto: string): number {
  const limpio = texto.replace(/−/g, "-").replace(/[^\d.,-]/g, "");
  if (/\.\d{2}$/.test(limpio) && limpio.includes(",")) return Number(limpio.replace(/,/g, ""));
  return Number(limpio.replace(/\./g, "").replace(",", "."));
}

/** Campos que comparten ambos paneles (ally `b2b-directo-*` / interno `b2b-*`) y que deben coincidir en paridad financiera. */
export const CAMPOS_PARIDAD = ["precio-programa", "venta-servicios", "pvp", "comision-programa", "participacion-servicios", "comision", "liquidacion-comision", "total-exigible"] as const;

/** Lee el desglose COMPLETO de un panel (falla si cualquier campo falta — nunca sustituye un valor ausente por texto explicativo). */
export async function leerDesglose(scope: Locator, prefijo: string): Promise<Record<(typeof CAMPOS_PARIDAD)[number], number>> {
  const out = {} as Record<(typeof CAMPOS_PARIDAD)[number], number>;
  for (const campo of CAMPOS_PARIDAD) {
    const loc = scope.locator(`[data-testid="${prefijo}-${campo}"]`);
    await expect(loc, `falta [data-testid="${prefijo}-${campo}"] — el desglose debe existir ÍNTEGRO, nunca parcial`).toBeVisible({ timeout: 10_000 });
    out[campo] = parseMonto(await loc.innerText());
  }
  return out;
}
