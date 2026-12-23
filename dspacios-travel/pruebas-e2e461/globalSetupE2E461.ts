// R23-1 / R23-1 follow-up (auditoría de seguridad de pruebas, dic-2026) — Playwright `globalSetup`:
// valida el destino desechable y ALINEA el servidor Next bajo prueba con ese mismo destino, UNA SOLA
// VEZ, antes de que se abra cualquier navegador o corra cualquier test. Si la config falta, está
// malformada, apunta fuera del allowlist, la identidad en vivo no se confirma, o el servidor Next
// (localhost:3100) está configurado contra un backend DISTINTO (o no expone el diagnóstico en absoluto),
// la corrida completa aborta aquí — ningún test llega a navegar, a hacer login ni a enviar un formulario.
//
// R23-1 follow-up (seguimiento, Codex): la ronda anterior solo validaba el PostgREST desechable en sí.
// El PostgREST validado y el servidor Next real bajo prueba son DOS procesos independientes — validar
// uno no prueba nada del otro. Esta versión pide al propio servidor Next (vía
// `app/api/e2e461-diagnostico/route.ts`, habilitado solo con `E2E461_DIAGNOSTICO_HABILITADO=1`) qué
// backend tiene configurado, y exige que coincida EXACTAMENTE con el destino ya validado antes de seguir.
import { obtenerDestinoE2E461 } from "../pruebas/support/destinoE2E461.mjs";
import { verificarBackendNextCoincide, APP_ORIGEN } from "./verificarBackendNext";
import path from "node:path";

export default async function globalSetupE2E461() {
  const destino = await obtenerDestinoE2E461();
  await verificarBackendNextCoincide(destino);

  // Tráfico saliente del lado Node (apiAuxiliar461.ts, specs con fetch directo, pruebas de integración)
  // queda restringido EXACTAMENTE a {app bajo prueba, PostgREST desechable ya validado} para el resto de
  // la corrida — ver pruebas-e2e461/guardiaRedE2E461.cjs. Se propaga vía variables de entorno normales
  // (heredadas por los procesos hijo que Playwright lance para los workers) y vía NODE_OPTIONS
  // auto-propagado (mismo patrón que pruebas/support/guardiaRedPruebasUnitarias.cjs).
  process.env.E2E461_ORIGENES_PERMITIDOS = [APP_ORIGEN, new URL(destino.url).origin].join(",");
  const bandera = `--require=${path.join(__dirname, "guardiaRedE2E461.cjs")}`;
  if (!(process.env.NODE_OPTIONS ?? "").includes(bandera)) {
    process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${bandera}`.trim();
  }
}
