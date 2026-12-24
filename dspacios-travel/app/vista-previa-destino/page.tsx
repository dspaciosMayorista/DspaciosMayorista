import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { VistaPreviaDestinoClient } from "./VistaPreviaDestinoClient";

// Ruta AUXILIAR del CMS: destino del <iframe> de la vista previa del
// formulario de destino (DestinoForm → preview-destino). Server Component
// SOLO para exigir sesión (mismo candado liviano de app/cms/layout.tsx; la
// edición misma ya exige superadmin en sus Server Actions) — nunca lee
// web_paginas/web_secciones aquí: todo el contenido llega por postMessage
// desde la ventana que la embebe. Vive FUERA de /cms a propósito para no
// heredar su layout (cabecera/nav), que no debe aparecer dentro del iframe.
export default async function VistaPreviaDestinoPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return <VistaPreviaDestinoClient />;
}
