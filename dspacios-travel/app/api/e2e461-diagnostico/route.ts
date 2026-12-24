import { NextResponse } from "next/server";

// R23-1 follow-up (auditoría de seguridad de pruebas, dic-2026) — El seguimiento de Codex señaló que
// validar el PostgREST desechable por separado NO prueba que el servidor Next bajo prueba (localhost:3100)
// esté realmente apuntando al mismo backend — un build/config distinto podría recibir el login/envío de
// formularios reales sin que nada lo detecte. Este endpoint expone el backend que ESTE proceso Next tiene
// configurado para que `pruebas-e2e461/globalSetupE2E461.ts` lo compare contra el destino ya validado,
// ANTES de que cualquier prueba navegue o envíe un formulario.
//
// `NEXT_PUBLIC_SUPABASE_URL` ya es público por definición (Next lo incrusta en el bundle del cliente que
// cualquier navegador descarga) — exponerlo aquí no agrega ninguna superficie nueva de información. Aun
// así, el endpoint entero falla cerrado (404) salvo que `E2E461_DIAGNOSTICO_HABILITADO=1` esté presente,
// para que no exista ni como ruta reconocible fuera de una corrida de pruebas E2E461 explícitamente
// preparada para ello.
export async function GET() {
  if (process.env.E2E461_DIAGNOSTICO_HABILITADO !== "1") {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.json({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null });
}
