import { createClient } from "@/lib/supabase/server";
import { contextoCotizacion, autorizaTenant } from "@/lib/cotizacion/acceso";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ResponsiveTableShell } from "@/components/ui/ResponsiveTableShell";
import { formatMoneda, formatMonedaDocumento, formatFechaLarga } from "@/lib/utils";
import CondicionesPanel from "@/components/cotizacion/CondicionesPanel";
import { condicionesParaUI, type FilaCondicionRowUI } from "@/lib/cotizacion/condicionesParaUI";
import { CotizacionAcciones } from "./CotizacionAcciones";
import { VigenciaCotizacion } from "./VigenciaCotizacion";
import { DescartarBtn } from "./DescartarBtn";
import { ConvertirManualBtn } from "./ConvertirManualBtn";
import { TitularEditor } from "./TitularEditor";
import { IncluyeEditor } from "./IncluyeEditor";
import { RecobroNinosEditor } from "./RecobroNinosEditor";
import { ServiciosCotizacionEditor } from "./ServiciosCotizacionEditor";
import { PanelDinamico } from "./PanelDinamico";
import { ConvertirCarritoBtn } from "./ConvertirCarritoBtn";
import { TerminosB2BAsistido } from "@/components/cotizacion/TerminosB2BAsistido";
import { leerPlanB2BDePayload } from "@/lib/cotizacion/asistidaB2B";
import { leerRecobroClienteDePayload } from "@/lib/cotizacion/recobroCarrito";
import { monedaOfertaDeCotizacion } from "@/lib/finanzas/cobroCarrito";
import { elegibilidadEdicion } from "@/lib/cotizacion/edicionServiciosManual";
import { servicioDesdeFila } from "@/lib/cotizacion/liquidacionManual";
import { resolverVinculosCotizacion } from "@/lib/reservar/vinculoServiciosCheckout";
import { ROLES_CONTRATO_COMPLETO, puedeEscribir } from "@/lib/roles";
import { SolicitudPendiente, type DatosSolicitudHotel } from "@/components/cotizacion/SolicitudPendiente";
import { estaPendienteTarifa } from "@/lib/reservar/solicitudHotel";
import { NetaSolicitudForm } from "./NetaSolicitudForm";
import { evaluarOcupacionHotel } from "@/lib/reservar/solicitudHotelServidor";
import { DesgloseInterno } from "@/components/cotizacion/DesgloseInterno";
import { ComposicionPrecio } from "@/components/cotizacion/ComposicionPrecio";
import { leerComposicionGuardada } from "@/lib/cotizacion/composicionServidor";
import { FichaComparativa } from "@/lib/cotizacion/comparativaDocumento";
import { abiertaConSalidaPasada, hoyBogota, MENSAJE_SALIDA_PASADA } from "@/lib/cotizacion/vigencia";
import PagosPreviosPanel, { type PagoPrevioUI } from "@/components/cotizacion/PagosPreviosPanel";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { ReintentarPersonasBtn } from "./ReintentarPersonasBtn";
import { EvidenciaAliadoPanel } from "@/components/cotizacion/EvidenciaAliadoPanel";
import { cargarEvidenciaAliado } from "@/lib/cotizacion/evidenciaAliadoServidor";
import { asesoresDeAgencia, puedeListarAsesores } from "@/lib/cotizacion/asesoresConversion";
import {
  mensajePersonas, participantesDesdeCotizacion, personasPendientes, versionTitular, type PuestoRegistrado,
} from "@/lib/personas/cotizacion";
import { altaPersonasCotizacion, logPersonasCotizacion } from "@/lib/personas/consulta";
import { leerFilaCotizacionPersonas } from "@/lib/personas/altaGuardada";

const TIPO_SERV_LABEL: Record<string, string> = {
  aereo: "Aéreo", hotel: "Hotel", traslado: "Traslado", asistencia: "Asistencia médica", otro: "Otro",
};

export const dynamic = "force-dynamic";

function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</div>
      <div className="text-sm text-gray-800">{value || "—"}</div>
    </div>
  );
}

export default async function CotizacionDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const sb = await createClient();
  const { data: c } = await sb
    .from("cotizaciones")
    .select("*")
    .eq("id", Number(id))
    .maybeSingle();

  if (!c) notFound();

  // Detalle interno: exige acceso al tenant de la cotización. Misma respuesta
  // (404) que "no existe" — no delata si el id pertenece a otra agencia.
  const ctxAcceso = await contextoCotizacion();
  if (!autorizaTenant(ctxAcceso, c.tenant)) notFound();

  // #42 (C7): puestos de esta cotización en el registro de personas. La tabla no tiene GRANT
  // para la sesión: se lee con service-role SOLO después de la comprobación de tenant de arriba,
  // y solo id/rol/activo/versión (nada de personas ni capturas). El aviso se CALCULA: titular
  // identificado sin puesto activo o pasajero con ref sin puesto.
  const cotizacionId = Number(c.id);
  const { data: puestosFila } = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await createAdminClient().from("cotizacion_participantes").select("id, rol, activo, version").eq("cotizacion_id", cotizacionId)
    : { data: null };
  const puestos: PuestoRegistrado[] = (puestosFila ?? []).map((p) => ({ id: p.id, rol: p.rol, activo: p.activo, version: p.version }));
  // #1: también una solicitud de hotel pendiente de tarifa tiene personas que registrar (migración 308).
  const admitePersonas = c.estado === "abierta" || c.estado === "pendiente_tarifa";
  const pendientesPersonas = admitePersonas ? personasPendientes(participantesDesdeCotizacion(c), puestos) : 0;

  async function reintentarPersonas(): Promise<{ ok: true } | { ok: false; error: string }> {
    "use server";
    // Acción de servidor: se vuelve a autenticar y a comprobar el tenant; la fachada SQL decide.
    const sesion = await createClient();
    const { data: { user } } = await sesion.auth.getUser();
    if (!user) return { ok: false, error: "No autorizado." };
    const { data: cot } = await sesion.from("cotizaciones").select("tenant, estado").eq("id", cotizacionId).maybeSingle();
    if (!cot || !autorizaTenant(await contextoCotizacion(), cot.tenant)) return { ok: false, error: "No tienes acceso a esta cotización." };
    if (cot.estado !== "abierta" && cot.estado !== "pendiente_tarifa") return { ok: false, error: "La cotización ya no está abierta; recarga la página." };
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, error: "No se pudo reintentar por un problema de configuración del servidor." };
    const admin = createAdminClient();
    const fila = await leerFilaCotizacionPersonas(admin, cotizacionId);
    if (!fila) return { ok: false, error: "Cotización no encontrada." };
    const alta = await altaPersonasCotizacion(admin, { fila, usuarioId: user.id, sellar: false });
    if (!alta.ok) {
      console.error(logPersonasCotizacion("reintento", cotizacionId, alta));
      return { ok: false, error: mensajePersonas(alta.codigo, "No se pudo registrar a las personas. Inténtalo de nuevo.") };
    }
    revalidatePath(`/dashboard/cotizaciones/${cotizacionId}`);
    return { ok: true };
  }
  const avisoPersonas = pendientesPersonas > 0
    ? <ReintentarPersonasBtn pendientes={pendientesPersonas} reintentar={reintentarPersonas} />
    : null;

  // #35: una comparativa (madre) no tiene editores, pagos ni conversión: tiene su propia ficha.
  if (c.modo === "comparativa") {
    return (
      <>
        {avisoPersonas && <div className="mx-auto max-w-3xl px-4 md:px-8">{avisoPersonas}</div>}
        <FichaComparativa madre={c} puedeResolver hoy={hoyBogota()} />
      </>
    );
  }

  // #120: solicitud de un hotel bajo solicitud, aún sin neta: sin precio, sin editores ni conversión. Solo producto/operaciones cargan la neta.
  if (estaPendienteTarifa(c.estado)) {
    const { data: { user } } = await sb.auth.getUser();
    const { data: perfil } = user ? await sb.from("usuarios").select("rol, activo").eq("id", user.id).maybeSingle() : { data: null };
    const puedeCargar = !!perfil?.activo && puedeEscribir("producto", perfil.rol);
    // Conteos de la solicitud guardada (adultos/niños/infantes) con las reglas de edad y de acomodación del hotel: el operador ve qué reparte y el servidor lo vuelve a calcular.
    const pagoSol = (c.payload ?? {}) as { hotelId?: number; habitaciones?: Record<string, number>; edadesMenores?: number[]; adultosReales?: number };
    const ocupacion = process.env.SUPABASE_SERVICE_ROLE_KEY && pagoSol.hotelId
      ? await evaluarOcupacionHotel(createAdminClient(), Number(pagoSol.hotelId), pagoSol.habitaciones ?? {}, pagoSol.edadesMenores ?? [], pagoSol.adultosReales)
      : { ok: false as const, error: "No se pudo leer la configuración del hotel." };
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 md:px-8">
        <SolicitudPendiente codigo={c.codigo} datos={(c.detalle as { solicitudHotel?: DatosSolicitudHotel } | null)?.solicitudHotel ?? null} />
        {avisoPersonas}
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800" data-testid="desglose-pendiente">Pendiente de valoración</p>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          {puedeCargar
            ? <NetaSolicitudForm cotizacionId={Number(c.id)} moneda={c.moneda ?? "COP"} conteos={ocupacion.ok ? ocupacion.conteos : null} errorOcupacion={ocupacion.ok ? null : ocupacion.error} />
            : <p className="text-sm text-gray-600">Esta solicitud espera la neta del hotel. Solo producto u operaciones pueden cargarla.</p>}
        </div>
        <DescartarBtn id={Number(c.id)} />
      </div>
    );
  }

  const esManual = c.tipo === "manual";
  // Cotización combinada generada desde el carrito del tarifario público
  // (Fase 2 — checkout): puede traer varios hoteles/tours en un solo
  // documento. La conversión (Fase 3, ConvertirCarritoBtn) usa su propio
  // motor (convertirCotizacionCarrito) porque puede generar más de un
  // contrato (uno por destino) — no reutiliza CotizacionAcciones, que asume
  // un solo hotel.
  const esCarrito = c.tipo === "carrito";
  // #461: cotización de PROGRAMA (B2B/B2C): se convierte en contrato por la reserva interna de siempre, precargada con lo cotizado (la compuerta de precio y la comisión B2B se recalculan allí).
  const esPrograma = c.tipo === "programa";
  const programaCotizado = esPrograma ? Number((c.payload as { programaCotizacion?: { programaId?: number } } | null)?.programaCotizacion?.programaId) || null : null;
  // #461: interés expresado por el visitante anónimo («Me interesa» en /cot/[token]) y su mensaje. La tabla es de lectura cerrada (service_role): se lee SOLO después de la comprobación de tenant de arriba,
  // y solo para la cotización de Programa abierta/convertida de esta página.
  // (La tabla de la migración 371 aún no está en types/database.ts: acceso sin tipo, como `avisos.cotizacion_id`; se quita al regenerar el esquema.)
  const { data: interesPrograma } = (esPrograma && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await (createAdminClient() as unknown as { from: (t: string) => { select: (c: string) => { eq: (a: string, b: number) => { maybeSingle: () => Promise<{ data: { creado_en: string; mensaje: string | null } | null }> } } } })
        .from("cotizacion_programa_intereses").select("creado_en, mensaje").eq("cotizacion_id", c.id).maybeSingle()
    : { data: null });
  // #461 (corrección Codex, dic-2026, item 5): el plan B2B de un programa (`payload.b2bAsistido` — `aliado_id`/`modo_compra`/`comision`/`total_exigible`/
  // `origen`/`asistido_por.rol`) tiene una forma MÁS CHICA que `PlanB2BCotizacion` (sin `pvp`/`impuesto`/`base`/`pct`/`aliado_nombre`): `leerPlanB2BDePayload`
  // (gateada a `esCarrito` más abajo) no lo cubre, así que el detalle interno NUNCA mostraba quién era el aliado ni su modalidad para una cotización de
  // programa — el único indicio visible era el aviso genérico de "interés" (ver más abajo). Se resuelve aparte, con la identidad REAL del catálogo
  // `aliados` (nunca un nombre de texto libre guardado por el navegador) — `origen: "aliado_directo"` es el ÚNICO valor que escribe hoy el flujo de
  // cotización personalizada de programas (`guardarCotizacionPrograma`/`reservarProgramaInterno`): no existe todavía un camino "asistida" para
  // programas, así que no se inventa esa rama aquí.
  const planB2BPrograma = esPrograma ? ((c.payload as { b2bAsistido?: { aliado_id?: number; modo_compra?: string; comision?: number; total_exigible?: number; origen?: string; asistido_por?: { rol?: string } } } | null)?.b2bAsistido ?? null) : null;
  const { data: aliadoProgramaDirecto } = (planB2BPrograma?.origen === "aliado_directo" && planB2BPrograma.aliado_id != null && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await createAdminClient().from("aliados").select("nombre, tipo").eq("id", planB2BPrograma.aliado_id).maybeSingle()
    : { data: null as { nombre: string; tipo: string } | null });
  // Solicitud de confirmación EXPLÍCITA (RPC `solicitar_contrato_cotizacion`, vigente = no reemplazada/cancelada): distinta de "cotizó con su plan B2B
  // congelado" — un aliado puede guardar una cotización y nunca pedir que se le confirme. La tabla es nueva (323), sin tipo en `types/database.ts`.
  // `mensaje` (376): lo que el aliado escribió al pedir — antes se perdía porque solo se llamaba el overload de 2 argumentos (323); `null` en
  // solicitudes de antes de la 376 o sin mensaje escrito.
  const { data: solicitudProgramaDirecto } = (esPrograma && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await (createAdminClient() as unknown as { from: (t: string) => { select: (c: string) => { eq: (a: string, b: number) => { eq: (a: string, b: string) => { maybeSingle: () => Promise<{ data: { creado_en: string; notificados: number; mensaje: string | null } | null }> } } } } })
        .from("cotizacion_solicitudes_contrato").select("creado_en, notificados, mensaje").eq("cotizacion_id", c.id).eq("estado", "solicitada").maybeSingle()
    : { data: null });
  // Abierta con la salida ya pasada (día de negocio de Bogotá): no se continúa ni se convierte; se muestra como tal en vez de «abierta».
  const salidaPasada = abiertaConSalidaPasada(c, hoyBogota());
  const moneda = c.moneda ?? "COP";
  const { data: serviciosManual } = esManual
    ? await sb.from("cotizacion_servicios").select("*").eq("cotizacion_id", c.id).order("orden")
    : { data: null };

  // Condiciones de pago por componente YA congeladas (migración 164). El panel
  // se enciende cuando existen filas (commit 4/5 las escribe al congelar); si
  // aún no hay snapshot, no renderiza nada. La tabla vive en el tipo base
  // (`types/database.ts`), así que se lee con el mismo cliente `sb`.
  const { data: condRows } = await sb
    .from("cotizacion_condiciones")
    .select("orden, tipo_componente, referencia_externa, valor_componente, condicion_pago_tipo, condicion_pago_pct_aplicable, condicion_pago_dias_saldo, monto_exigido, restriccion_comercial")
    .eq("cotizacion_id", c.id)
    .order("orden");
  const condicionesUI = condicionesParaUI((condRows ?? []) as FilaCondicionRowUI[]);

  const { data: { user } } = await sb.auth.getUser();
  const { data: perfil } = user ? await sb.from("usuarios").select("rol, nombre, activo, tenant").eq("id", user.id).single() : { data: null };
  const esSuperadmin = perfil?.rol === "superadmin";
  // El panel de pagos previos (migración 164) lo ve/opera solo el rol
  // autorizado — la MISMA lista que `_autorizado_pago_previo` en SQL.
  const esPagoAutorizado =
    !!perfil?.rol && (ROLES_CONTRATO_COMPLETO as readonly string[]).includes(perfil.rol);

  // Snapshot congelado (164) + pagos previos: solo se leen para el rol
  // autorizado en una cotización ABIERTA (RLS de `cotizacion_pagos_previos`).
  const lecturaPagos = esPagoAutorizado && c.estado === "abierta";
  const { data: congeladoCot } = lecturaPagos
    ? await sb
        .from("cotizaciones")
        .select("condicion_pago_congelada_en, trm_autoritativa, monto_exigido_total, monto_exigido_total_cop")
        .eq("id", c.id)
        .maybeSingle()
    : { data: null };
  const { data: pagosPrevios } = lecturaPagos
    ? await sb
        .from("cotizacion_pagos_previos")
        .select("id, monto_cop, trm, fecha_pago, forma_pago, referencia, estado")
        .eq("cotizacion_id", c.id)
        .order("id", { ascending: false })
    : { data: null };
  // #50: sello de la modalidad PVP/NETO (solo roles de pago; service-role, DESPUÉS de la comprobación
  // de tenant de arriba). En NETO el panel de pagos trabaja sobre el total NETO, no sobre el PVP.
  const { data: selloNeto } = esPagoAutorizado && esManual && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await createAdminClient()
        .from("cotizacion_neto")
        .select("modalidad, pvp_total, neto_total, descuento_total, comision_ordinaria, participacion_recobro, base_comision, reconoce_recobro, margen, piso, autorizado_rol")
        .eq("cotizacion_id", cotizacionId)
        .maybeSingle()
    : { data: null };
  const esNeto = selloNeto?.modalidad === "neto" && Number(selloNeto.neto_total) > 0;
  // Composición privada del precio (netas y markup): solo roles con acceso a costos y DESPUÉS de la comprobación de tenant de arriba. null = no se conservó.
  const composicionGuardada = esPagoAutorizado && !esManual && process.env.SUPABASE_SERVICE_ROLE_KEY ? await leerComposicionGuardada(createAdminClient(), cotizacionId) : null;
  // Los asesores internos son los usuarios con rol 'venta'.
  const { data: asesoresRls } = await sb.from("usuarios").select("nombre, email").eq("rol", "venta").eq("activo", true).order("nombre");
  // O-3: administración/gerencia/operaciones NO leen `usuarios` por RLS (solo su perfil) y el asesor es obligatorio para ellas: reciben una lista ESTRECHA (nombre y correo de los `venta` activos de la MISMA agencia de la cotización).
  const asesores = puedeListarAsesores(perfil ?? null, c.tenant ?? null) ? await asesoresDeAgencia(c.tenant as string) : asesoresRls;
  // O-3: evidencia previa que el aliado adjuntó a esta cotización (RLS decide qué rol la ve) y pasajeros adicionales que escribió (los precarga la conversión).
  const evidenciaAliado = esPagoAutorizado ? await cargarEvidenciaAliado(sb, [c.id]) : { evidencias: [], codigos: {} };
  const { data: pasAliadoFila } = (esCarrito || c.tipo === "tarifario") ? await (sb as unknown as { from: (t: string) => { select: (c: string) => { eq: (a: string, b: number) => { maybeSingle: () => PromiseLike<{ data: { pasajeros: { nombres: string; apellidos: string; tipoDoc: string; numeroDoc: string; fechaNacimiento: string; nacionalidad: string }[] } | null }> } } } }).from("cotizacion_pasajeros_aliado").select("pasajeros").eq("cotizacion_id", c.id).maybeSingle() : { data: null };
  // % por defecto del recobro para el aliado en B2B (editor de niños/recobro).
  const { data: paramDist } = await sb.from("parametros_tributarios").select("valor").eq("parametro", "recobro_pct_aliado_b2b").maybeSingle();
  const pctAliadoB2B = Number(paramDist?.valor ?? 0.5);
  const payload = (c.payload ?? {}) as {
    pasajeros?: unknown[]; infantes?: number;
    cliente?: { nombres?: string; apellidos?: string; tipoDoc?: string; numeroDoc?: string; nacimiento?: string; telefono?: string; email?: string };
    ninos?: number; tarifaNino?: number; recobro?: number; recobroAliado?: number;
    tipoAsesor?: "interno" | "agencia" | "freelance";
  };
  // #461 (corrección): contacto del visitante/cliente YA guardado en `payload.cliente` al cotizar (guardarCotizacionPrograma, reservar/actions.ts) — nunca se mostraba aquí, obligando a abrir el PDF.
  // Solo datos realmente suministrados (sin inventar "CC"/email); el acceso ya pasó por `autorizaTenant` arriba, así que no hace falta ninguna lectura privilegiada adicional.
  const contactoCliente = esPrograma ? { nombres: payload.cliente?.nombres ?? "", apellidos: payload.cliente?.apellidos ?? "", telefono: payload.cliente?.telefono ?? "", email: payload.cliente?.email ?? "" } : null;
  const esB2B = (payload.tipoAsesor ?? "interno") !== "interno";
  const tienePasajeros = Array.isArray(payload.pasajeros) && payload.pasajeros.length > 0;
  // 234: una oferta #63 en USD cotizada SIN TRM (todas sus fuentes en USD) pide, al convertir a contrato, la TRM provisional con la que se
  // congela el equivalente en pesos de las obligaciones. Con TRM de publicación (o en COP) no se pide nada.
  const oferta63Cot = (payload as unknown as { oferta63?: { trm?: number | null } | null }).oferta63 ?? null;
  const pideTrmProvisional = oferta63Cot != null && (c.moneda ?? "COP") === "USD" && oferta63Cot.trm == null;
  const clientePre = {
    nombres: payload.cliente?.nombres ?? "",
    apellidos: payload.cliente?.apellidos ?? "",
    tipoDoc: payload.cliente?.tipoDoc ?? "CC",
    numeroDoc: payload.cliente?.numeroDoc ?? "",
  };

  // Datos propios del carrito: pax máximo (para dimensionar la captura de
  // pasajeros) y destinos distintos (para ofrecer "1 contrato por destino").
  const payloadCarrito = (c.payload ?? {}) as {
    items?: { destino: string | null; pax: number; fechaIda: string | null; hotelNombre: string; ref?: string; paqueteId?: number; precio?: number }[];
    tours?: { nombre?: string; destino: string | null; pax: number; fechaIda?: string | null; paqueteId?: number; hotelRef?: string | null; precio?: number }[];
    cliente?: { nombres?: string; apellidos?: string; numeroDoc?: string; tipoDoc?: string };
    manuales?: { clase?: string; nombre?: string; pax?: number; precio?: number; moneda?: string; hotelRef?: string | null }[];
  };
  const itemsCarrito = payloadCarrito.items ?? [];
  const toursCarrito = payloadCarrito.tours ?? [];
  // Vínculo servicio ↔ hotel (`hotelRef` del checkout): misma validación que
  // la conversión. Un servicio vinculado no aporta un destino propio — va en
  // el contrato de su hotel. Cotizaciones anteriores: todos independientes.
  const vinculosCarrito = resolverVinculosCotizacion(toursCarrito, itemsCarrito);
  const hotelDeTourCarrito = vinculosCarrito.ok ? vinculosCarrito.hotelDeTour : toursCarrito.map(() => null);
  const destinosCarrito = [...new Set([
    ...itemsCarrito.map((i) => i.destino),
    ...toursCarrito.filter((_, j) => hotelDeTourCarrito[j] == null).map((t) => t.destino),
  ].filter((d): d is string => !!d))];
  const paxCarrito = Math.max(1, ...itemsCarrito.map((i) => i.pax || 0), ...toursCarrito.map((t) => t.pax || 0));
  const clienteCarritoPre = {
    nombres: payloadCarrito.cliente?.nombres ?? "",
    apellidos: payloadCarrito.cliente?.apellidos ?? "",
    numeroDoc: payloadCarrito.cliente?.numeroDoc ?? "",
    tipoDoc: payloadCarrito.cliente?.tipoDoc ?? "",
  };
  const detalleCarrito = (c.detalle ?? {}) as { contratos?: string[]; contratosPorGrupo?: Record<string, string> };
  const contratosCarrito = detalleCarrito.contratos ?? (c.numero_contrato ? [c.numero_contrato] : []);
  // #102: términos de una venta B2B ASISTIDA, congelados al cotizar. Presente pero ilegible ⇒ se avisa y la conversión también lo rechaza.
  const lecturaB2B = esCarrito ? leerPlanB2BDePayload(c.payload) : { ok: true as const, plan: null };
  const planB2B = lecturaB2B.ok ? lecturaB2B.plan : null;
  const netaB2B = planB2B?.modo_compra === "neta";
  // Clave de cada unidad en el plan congelado (mismo orden que `itemsCarrito` y `toursCarrito`): `ref` del ítem y `tour-N` por posición.
  const clavesUnidadesB2B = [...itemsCarrito.map((i) => i.ref ?? ""), ...toursCarrito.map((_, j) => `tour-${j}`)];

  // Desglose interno: servicios + niños + recobro (oculto al cliente) = total.
  const detalleM = (c.detalle ?? {}) as { recobro?: { total?: number; empresa?: number; aliado?: number }; venta?: { ninos?: number } };
  const serviciosSubtotal = (serviciosManual ?? []).reduce((s, x) => s + (Number(x.valor) || 0), 0);
  const recobroTotal = Number(detalleM.recobro?.total ?? 0);
  const recobroEmpresa = Number(detalleM.recobro?.empresa ?? 0);
  const recobroAliado = Number(detalleM.recobro?.aliado ?? 0);
  // Niños: el renglón congelado del documento ("Tarifa por niño"), no un residuo del total.
  const itemNinos = ((c.detalle as { items?: { descripcion?: string; valor?: number }[] } | null)?.items ?? []).find((i) => i.descripcion === "Tarifa por niño");
  const ninosSubtotal = Number(itemNinos?.valor) || 0;
  const sinDesglosar = Math.round(((Number(c.precio_venta) || 0) - serviciosSubtotal - ninosSubtotal - recobroTotal) * 100) / 100;
  const numNinos = Number(detalleM.venta?.ninos ?? 0);

  // #39 fase 1: editar servicios y niños/recobro SOLO en una manual simple abierta
  // que nunca tuvo pago, vigente, con la edición habilitada (frontera de la 217
  // activa y sin suspensión); `venta` solo en las que creó. La RPC vuelve a
  // comprobar todo con la fila bloqueada: esto solo decide qué se muestra.
  const { data: edicionHabilitada } = esManual && c.estado === "abierta"
    ? await sb.rpc("edicion_cotizaciones_habilitada")
    : { data: false };
  const elegibilidad = elegibilidadEdicion(c, {
    actor: { id: user?.id ?? null, rol: perfil?.rol ?? null, activo: perfil?.activo === true },
    habilitada: edicionHabilitada === true,
    hoy: hoyBogota(),
    // Solo los roles de pago leen los pagos (RLS); para el resto basta el congelado
    // (el primer pago siempre congela) y la base vuelve a comprobarlo.
    tienePagos: (pagosPrevios ?? []).length > 0,
    netoFijado: esNeto, // #48: una cotización con NETO fijado no se edita (el sello quedaría desactualizado)
  });
  const avisoEdicion = !elegibilidad.ok && ["VENCIDA", "CON_PAGOS", "CONGELADA", "AUTOR", "NETO_FIJADO"].includes(elegibilidad.codigo)
    ? elegibilidad.mensaje
    : null;
  // #82: paquete 100 % dinámico → panel propio (valores con versión, costos reales, versiones mostradas).
  const esDinamico = ((c as unknown as { paquete_din_id?: number | null }).paquete_din_id ?? null) != null;
  const { data: versionesDin } = esDinamico
    ? await (sb as unknown as { from: (t: string) => { select: (s: string) => { eq: (k: string, v: number) => { order: (k: string, o: { ascending: boolean }) => Promise<{ data: { version: number; motivo: string; precio_venta: number; creado_en: string; mostrada_en: string | null }[] | null }> } } } })
        .from("cotizacion_versiones").select("version, motivo, precio_venta, creado_en, mostrada_en").eq("cotizacion_id", c.id).order("version", { ascending: false })
    : { data: null };
  const puedeCostosDin = ["superadmin", "gerencia", "administracion", "operaciones"].includes(perfil?.rol ?? "");

  return (
    <div className="mx-auto max-w-3xl p-4 md:p-8">
      <Link href="/dashboard/cotizaciones" className="text-sm text-gray-400 hover:text-gray-600">
        ← Volver a cotizaciones
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-semibold text-gray-900">{c.codigo}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {c.cliente ?? "—"} · {c.destino ?? "—"} · Viaje {formatFechaLarga(c.fecha_salida)}
          </p>
          {netaB2B && (
            <p className="mt-0.5 text-xs text-gray-500" data-testid="ficha-titular">
              Cliente: aliado · Titular de la reserva: {`${clienteCarritoPre.nombres} ${clienteCarritoPre.apellidos}`.trim() || "—"}
            </p>
          )}
          {salidaPasada ? (
            <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700" data-testid="ficha-salida-pasada">
              <span className="mr-2 rounded-full bg-red-100 px-2 py-0.5">Salida pasada</span>{MENSAJE_SALIDA_PASADA}
            </div>
          ) : (
            <span className="mt-2 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">
              {c.estado}
            </span>
          )}
        </div>
        <Link href={`/cotizacion/${id}`} target="_blank">
          <Button style={{ backgroundColor: "var(--brand-primary)" }}>Ver / Imprimir cotización →</Button>
        </Link>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl p-4 text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
          <div className="text-xs opacity-80">{netaB2B ? "Total exigible (NETO)" : "Precio de venta"}</div>
          <div className="text-xl font-bold">{formatMoneda(netaB2B && planB2B ? planB2B.total_exigible : c.precio_venta ?? 0, moneda)}</div>
          {netaB2B && <div className="text-[11px] opacity-80">PVP {formatMoneda(c.precio_venta ?? 0, moneda)} − comisión {formatMoneda(planB2B?.comision ?? 0, moneda)}</div>}
        </div>
        <Dato label="Pasajeros" value={String(c.pax ?? "—")} />
        <VigenciaCotizacion id={c.id} vigencia={c.vigencia_hasta} fechaSalida={c.fecha_salida} editable={c.estado === "abierta" && !salidaPasada} estado={c.estado} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Dato label="Hotel" value={c.hotel ?? "—"} />
        <Dato label="Plan" value={c.plan_nombre ?? "—"} />
        <Dato label="Fechas" value={`${formatFechaLarga(c.fecha_salida)} → ${formatFechaLarga(c.fecha_regreso)}`} />
        <Dato label="Asesor" value={c.asesor ?? "—"} />
      </div>

      {/* #461 (owner follow-up): contacto guardado del visitante/cliente de una cotización de Programa, visible aquí mismo para que el personal interno no tenga que abrir el PDF.
          Solo lo guardado realmente (nunca se inventa un correo o un nombre): un dato ausente se muestra como "—", igual que el resto de esta ficha. */}
      {contactoCliente && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="contacto-visitante-programa">
          <Dato label="Nombre" value={`${contactoCliente.nombres} ${contactoCliente.apellidos}`.trim() || "—"} />
          <Dato label="Teléfono" value={contactoCliente.telefono || "—"} />
          <Dato label="Correo" value={contactoCliente.email || "—"} />
        </div>
      )}

      {avisoPersonas}

      {planB2B && <div className="mt-4"><TerminosB2BAsistido plan={planB2B} /></div>}
      {!lecturaB2B.ok && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{lecturaB2B.error}</p>
      )}

      <CondicionesPanel ui={condicionesUI} moneda={moneda} />

      {!esManual && <DesgloseInterno cot={c} moneda={moneda} />}
      {!esManual && esPagoAutorizado && <ComposicionPrecio guardada={composicionGuardada} totalCotizacion={Number(c.precio_venta) || 0} recobro={planB2B?.recobro?.total ?? (() => { const rc = leerRecobroClienteDePayload(c.payload, itemsCarrito.map((x) => x.ref).filter((r): r is string => typeof r === "string"), !!planB2B); return rc.ok ? (rc.valor?.total ?? 0) : 0; })()} />}

      {esManual && (
        <div className="mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-700">Servicios cotizados</div>
          <ResponsiveTableShell minWidth={640} className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="bg-gray-50 text-left text-xs uppercase text-gray-400">
                <th className="px-4 py-2">Tipo</th><th className="px-4 py-2">Plataforma</th><th className="px-4 py-2">Servicio</th>
                <th className="px-4 py-2">Proveedor</th><th className="px-4 py-2 text-right">Valor</th>
              </tr></thead>
              <tbody>
                {(serviciosManual ?? []).map((s) => (
                  <tr key={s.id} className="border-t border-gray-50">
                    <td className="px-4 py-2 text-gray-700" data-label="Tipo">{TIPO_SERV_LABEL[s.tipo_servicio] ?? s.tipo_servicio}</td>
                    <td className="px-4 py-2 text-gray-500" data-label="Plataforma">{s.plataforma ?? "—"}</td>
                    <td className="px-4 py-2 text-gray-500" data-label="Servicio">{s.nombre_servicio ?? "—"}</td>
                    <td className="px-4 py-2 text-gray-500" data-label="Proveedor">{s.proveedor ?? "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-700" data-label="Valor">{formatMoneda(s.valor ?? 0, moneda)}</td>
                  </tr>
                ))}
                {!serviciosManual?.length && <tr><td colSpan={5} className="px-4 py-4 text-center text-gray-400">Sin servicios.</td></tr>}
              </tbody>
              <tfoot className="text-sm">
                <tr className="border-t border-gray-100 text-gray-500">
                  <td className="px-4 py-2" colSpan={4}>Subtotal servicios</td>
                  <td className="px-4 py-2 text-right tabular-nums" data-label="Valor">{formatMoneda(serviciosSubtotal, moneda)}</td>
                </tr>
                {numNinos > 0 && (
                  <tr className="text-gray-500">
                    <td className="px-4 py-2" colSpan={4}>Niños ({numNinos})</td>
                    <td className="px-4 py-2 text-right tabular-nums" data-label="Valor">{formatMoneda(ninosSubtotal, moneda)}</td>
                  </tr>
                )}
                {recobroTotal > 0 && (
                  <tr className="text-amber-700">
                    <td className="px-4 py-2" colSpan={4}>
                      Recobro <span className="text-[11px] text-amber-600">(oculto al cliente · empresa {formatMoneda(recobroEmpresa, moneda)}{recobroAliado > 0 ? ` · aliado ${formatMoneda(recobroAliado, moneda)}` : ""})</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums" data-label="Valor">{formatMoneda(recobroTotal, moneda)}</td>
                  </tr>
                )}
                {sinDesglosar !== 0 && (
                  <tr className="text-amber-700" data-testid="desglose-manual-diferencia">
                    <td className="px-4 py-2" colSpan={4}>Sin desglosar (la cotización no guardó este importe por separado)</td>
                    <td className="px-4 py-2 text-right tabular-nums" data-label="Valor">{formatMoneda(sinDesglosar, moneda)}</td>
                  </tr>
                )}
                <tr className="border-t border-gray-200 font-medium">
                  <td className="px-4 py-2" colSpan={4}>Total</td>
                  <td className="px-4 py-2 text-right tabular-nums" data-label="Valor">{formatMoneda(c.precio_venta ?? 0, moneda)}</td>
                </tr>
              </tfoot>
            </table>
          </ResponsiveTableShell>
        </div>
      )}

      {esManual && c.estado === "abierta" && (
        <div className="mt-6 space-y-4">
          <TitularEditor
            id={c.id}
            version={versionTitular(puestos)}
            inicial={{
              nombres: payload.cliente?.nombres ?? "",
              apellidos: payload.cliente?.apellidos ?? "",
              // #42: el tipo tal como está guardado; vacío = sin tipo (nunca un "CC" supuesto).
              tipoDoc: payload.cliente?.tipoDoc ?? "",
              numeroDoc: payload.cliente?.numeroDoc ?? "",
              nacimiento: payload.cliente?.nacimiento ?? "",
              telefono: payload.cliente?.telefono ?? "",
              email: payload.cliente?.email ?? "",
            }}
          />
          <IncluyeEditor
            id={c.id}
            incluye={String((c.detalle as { incluye?: string } | null)?.incluye ?? "")}
            noIncluye={String((c.detalle as { noIncluye?: string } | null)?.noIncluye ?? "")}
          />
          {esDinamico ? (
            <PanelDinamico
              id={c.id}
              moneda={moneda}
              revEsperada={c.economico_rev}
              puedeEditar={elegibilidad.ok}
              puedeCostos={puedeCostosDin}
              componentes={(serviciosManual ?? []).map((s) => ({
                orden: s.orden, nombre: s.nombre_servicio ?? "Componente", valor: Number(s.valor) || 0, costo: Number(s.costo_neto) || 0,
                proveedor: s.proveedor ?? "", exigeCosto: (s as unknown as { exige_costo?: boolean }).exige_costo === true,
              }))}
              versiones={(versionesDin ?? []).map((v) => ({ version: v.version, motivo: v.motivo, precio: Number(v.precio_venta), creadaEn: v.creado_en, mostradaEn: v.mostrada_en }))}
            />
          ) : elegibilidad.ok ? (
            <>
              <ServiciosCotizacionEditor
                id={c.id}
                moneda={moneda}
                revEsperada={c.economico_rev}
                extrasTotal={recobroTotal + ninosSubtotal}
                inicial={(serviciosManual ?? []).map(servicioDesdeFila)}
              />
              <RecobroNinosEditor
                id={c.id}
                moneda={moneda}
                esB2B={esB2B}
                pctAliadoB2B={pctAliadoB2B}
                revEsperada={c.economico_rev}
                inicial={{
                  ninos: Number(payload.ninos ?? detalleM.venta?.ninos ?? 0),
                  tarifaNino: Number(payload.tarifaNino ?? 0),
                  recobro: Number(payload.recobro ?? detalleM.recobro?.total ?? 0),
                  recobroAliado: Number(payload.recobroAliado ?? detalleM.recobro?.aliado ?? 0),
                }}
              />
            </>
          ) : avisoEdicion ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Servicios, niños y recobro no se pueden editar: {avisoEdicion}
            </p>
          ) : null}
        </div>
      )}

      <EvidenciaAliadoPanel evidencias={evidenciaAliado.evidencias} codigos={evidenciaAliado.codigos} antesDe="registrar un pago" />

      {/* Pagos previos + congelado de condiciones (migración 164, Commit 4).
          Solo cotización manual ABIERTA y rol autorizado; las demás tipos
          (single/carrito) llegan con la conversión a contrato único. */}
      {lecturaPagos && c.tipo === "manual" && (
        <PagosPreviosPanel
          cotizacionId={c.id}
          moneda={moneda}
          congelado={!!congeladoCot?.condicion_pago_congelada_en}
          montoExigidoMoneda={congeladoCot?.monto_exigido_total ?? null}
          montoExigidoCop={congeladoCot?.monto_exigido_total_cop ?? null}
          precioTotalMoneda={esNeto && selloNeto ? Number(selloNeto.neto_total) : Number(c.precio_venta) || 0}
          neto={esNeto && selloNeto ? {
            pvp: Number(selloNeto.pvp_total), neto: Number(selloNeto.neto_total), descuento: Number(selloNeto.descuento_total) || 0,
            ordinaria: Number(selloNeto.comision_ordinaria) || 0, participacion: Number(selloNeto.participacion_recobro) || 0,
            base: Number(selloNeto.base_comision) || 0, reconoce: selloNeto.reconoce_recobro === true,
            margen: Number(selloNeto.margen) || 0, piso: Number(selloNeto.piso) || 0, autorizadoRol: selloNeto.autorizado_rol ?? null,
          } : null}
          trmAutoritativa={congeladoCot?.trm_autoritativa ?? null}
          pagos={(pagosPrevios ?? []) as PagoPrevioUI[]}
        />
      )}

      {/*
       * #461 (corrección Codex, dic-2026, item 5): dos avisos DISTINTOS para dos cosas distintas, nunca el mismo bloque para ambas.
       * `solicitudProgramaDirecto` = un ALIADO IDENTIFICADO (sesión propia, dueño verificado de esta cotización) pidió confirmar — la
       * MISMA solicitud que dispara el aviso "Solicitud de contrato de un aliado" (nunca "visitante"; ver `registrarInteresCotizacionPrograma`
       * en `reservar/actions.ts`, que ahora distingue esto de un clic anónimo en "Me interesa" ANTES de decidir a qué mecanismo delegar).
       * `interesPrograma` = interés genuinamente anónimo (sin sesión, o con sesión de alguien que NO es el dueño de esta cotización) — se
       * sigue mostrando igual que siempre, SOLO cuando no hay una solicitud identificada que ya lo explique mejor.
       */}
      {solicitudProgramaDirecto && (
        <div className="mt-8 rounded-xl border border-sky-200 bg-sky-50 p-4" data-testid="solicitud-b2b-directa">
          <p className="text-sm font-semibold text-sky-800">
            {aliadoProgramaDirecto ? `${aliadoProgramaDirecto.nombre} (${aliadoProgramaDirecto.tipo === "agencia" ? "Agencia" : "Freelance"})` : "Un aliado"} pidió confirmar esta cotización
          </p>
          <p className="mt-1 text-xs text-sky-700">
            {new Date(solicitudProgramaDirecto.creado_en).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "long", timeStyle: "short" })}
          </p>
          {planB2BPrograma && (
            <p className="mt-2 text-sm text-gray-800">
              Modalidad: <strong>{planB2BPrograma.modo_compra === "neta" ? "NETO (comisión descontada)" : "PVP (comisión pendiente)"}</strong>
              {/* #461 (corrección Codex, dic-2026 — ronda 2, item 3): USD con centavos (ej. participación de 7,50) se muestra EXACTA — `formatMoneda`
                  redondea el USD al dólar entero (mismo criterio que `TerminosB2BAsistido`/`TerminosB2BDirecto`). */}
              {typeof planB2BPrograma.comision === "number" && (
                <> · Comisión del aliado: <strong>{String(c.moneda).toUpperCase() === "USD" && !Number.isInteger(planB2BPrograma.comision) ? formatMonedaDocumento(planB2BPrograma.comision, c.moneda ?? "COP") : formatMoneda(planB2BPrograma.comision, c.moneda ?? "COP")}</strong></>
              )}
            </p>
          )}
          {/* #461 (corrección Codex, dic-2026 — ronda 3, item 1): el mensaje que el aliado escribió al pedir confirmar (migración 376) — antes se perdía. */}
          {solicitudProgramaDirecto.mensaje && (
            <p className="mt-2 whitespace-pre-line text-sm text-gray-800" data-testid="solicitud-b2b-directa-mensaje">
              {solicitudProgramaDirecto.mensaje}
            </p>
          )}
        </div>
      )}
      {!solicitudProgramaDirecto && interesPrograma && (
        <div className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 p-4" data-testid="interes-cotizacion">
          <p className="text-sm font-semibold text-emerald-800">El visitante expresó interés en esta cotización</p>
          <p className="mt-1 text-xs text-emerald-700">
            {new Date(interesPrograma.creado_en).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "long", timeStyle: "short" })}
          </p>
          <p className="mt-2 whitespace-pre-line text-sm text-gray-800" data-testid="interes-mensaje">
            {interesPrograma.mensaje ? interesPrograma.mensaje : <span className="text-gray-500">Sin mensaje.</span>}
          </p>
        </div>
      )}

      <div className="mt-8 rounded-xl border border-gray-200 bg-white p-5">
        {salidaPasada ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-600">Esta cotización no se puede continuar ni convertir en contrato: genera una cotización nueva.</p>
            {(esManual || esCarrito) && <DescartarBtn id={c.id} />}
          </div>
        ) : esPrograma ? (
          c.estado === "abierta" && programaCotizado ? (
            <div className="flex flex-wrap items-center justify-between gap-3" data-testid="cotizacion-programa-acciones">
              <p className="text-sm text-gray-600">Cotización de programa. Convertirla abre la reserva interna precargada: se vuelve a calcular el precio y, si cambió desde que se cotizó, se pide confirmarlo de forma expresa. No se crea nada hasta generar la reserva.</p>
              <Link href={`/dashboard/reservar/programa/${programaCotizado}?cotizacion=${c.id}`}>
                <Button style={{ backgroundColor: "var(--brand-primary)" }}>Convertir en contrato →</Button>
              </Link>
            </div>
          ) : c.estado === "convertida" && c.numero_contrato ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600">Convertida en contrato <span className="font-mono font-medium text-gray-800">{c.numero_contrato}</span>.</p>
              <Link href={`/dashboard/contratos/${encodeURIComponent(c.numero_contrato)}`}><Button style={{ backgroundColor: "var(--brand-primary)" }}>Ver contrato →</Button></Link>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Cotización cerrada.</p>
          )
        ) : esManual ? (
          c.estado === "abierta" ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-500">Cotización dinámica. Genera el contrato para confirmarla o descártala.</p>
              <div className="flex flex-wrap items-center gap-2">
                <DescartarBtn id={c.id} />
                <ConvertirManualBtn id={c.id} />
              </div>
            </div>
          ) : c.estado === "convertida" && c.numero_contrato ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600">
                Convertida en contrato <span className="font-mono font-medium text-gray-800">{c.numero_contrato}</span>.
              </p>
              <Link href={`/dashboard/contratos/${encodeURIComponent(c.numero_contrato)}`}>
                <Button style={{ backgroundColor: "var(--brand-primary)" }}>Ver contrato →</Button>
              </Link>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Cotización descartada.</p>
          )
        ) : esCarrito ? (
          c.estado === "abierta" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-gray-500">Cotización combinada del carrito (tarifario público).</p>
                <DescartarBtn id={c.id} />
              </div>
              <ConvertirCarritoBtn
                id={c.id}
                pax={paxCarrito}
                items={itemsCarrito.map((i) => ({ hotelNombre: i.hotelNombre, destino: i.destino, pax: i.pax, fechaIda: i.fechaIda ?? null, precio: Number(i.precio) || 0 }))}
                tours={toursCarrito.map((t, j) => ({ nombre: t.nombre ?? "Tour", destino: t.destino, pax: t.pax, fechaIda: t.fechaIda ?? null, hotelIndice: hotelDeTourCarrito[j] ?? null, precio: Number(t.precio) || 0 }))}
                contratosPorGrupo={detalleCarrito.contratosPorGrupo ?? {}}
                recobroUnidades={itemsCarrito.map((i) => { const rc = leerRecobroClienteDePayload(c.payload, itemsCarrito.map((x) => x.ref).filter((r): r is string => typeof r === "string"), !!planB2B); return rc.ok ? (rc.valor?.lineas.find((l) => l.clave === i.ref)?.recobro ?? 0) : 0; })}
                manuales={(payloadCarrito.manuales ?? []).map((m) => {
                  // Un vuelo va al contrato de SU hotel (por `hotelRef`); un «otro servicio», al primero.
                  const idx = m.clase === "vuelo" ? itemsCarrito.findIndex((i) => i.ref === m.hotelRef) : -1;
                  return { nombre: m.nombre ?? "Servicio manual", pax: Number(m.pax) || 0, precio: Number(m.precio) || 0, moneda: m.moneda ?? "COP", hotelIndice: idx >= 0 ? idx : null };
                })}
                monedaOferta={monedaOfertaDeCotizacion(c.moneda, c.payload)}
                b2b={planB2B ? { plan: planB2B, clavesUnidades: clavesUnidadesB2B } : null}
                b2bError={lecturaB2B.ok ? null : lecturaB2B.error}
                vinculoError={vinculosCarrito.ok ? null : vinculosCarrito.error}
                destinos={destinosCarrito}
                cliente={clienteCarritoPre}
                esSuperadmin={esSuperadmin}
                asesores={asesores ?? []}
                miNombre={perfil?.nombre ?? ""}
                miRolVenta={perfil?.rol === "venta"}
                pasajerosAliado={pasAliadoFila?.pasajeros ?? []}
              />
            </div>
          ) : c.estado === "convertida" && contratosCarrito.length ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600">
                Convertida en {contratosCarrito.length > 1 ? `${contratosCarrito.length} contratos` : "contrato"}:{" "}
                {contratosCarrito.map((n, i) => (
                  <span key={n}>
                    <span className="font-mono font-medium text-gray-800">{n}</span>
                    {i < contratosCarrito.length - 1 ? ", " : ""}
                  </span>
                ))}
              </p>
              <div className="flex flex-wrap gap-2">
                {contratosCarrito.map((n) => (
                  <Link key={n} href={`/dashboard/contratos/${encodeURIComponent(n)}`}>
                    <Button style={{ backgroundColor: "var(--brand-primary)" }}>Ver {n} →</Button>
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-500">Cotización descartada.</p>
          )
        ) : c.estado === "abierta" ? (
          <CotizacionAcciones
            id={c.id}
            pax={c.pax ?? 1}
            infantes={payload.infantes ?? 0}
            tienePasajeros={tienePasajeros}
            cliente={clientePre}
            esSuperadmin={esSuperadmin}
            asesores={asesores ?? []}
            miNombre={perfil?.nombre ?? ""}
            miRolVenta={perfil?.rol === "venta"}
            pideTrmProvisional={pideTrmProvisional}
            pideTrmCosto={c.moneda === "USD" && oferta63Cot == null}
            permiteMonedaCobro={oferta63Cot != null}
            monedaOferta={c.moneda ?? "COP"}
            totalOferta={Number(c.precio_venta ?? 0)}
            // O-3: solo si la cotización aún no trae pasajeros (si los trae, la conversión es directa y la lista del aliado no se usa: la base ya lo rechaza al guardar).
            pasajerosAliado={tienePasajeros ? [] : (pasAliadoFila?.pasajeros ?? [])}
            // Fecha con la que el servidor y la base clasifican infantes y adultos responsables.
            fechaReferencia={c.fecha_salida ?? (c.payload as { fechaIda?: string } | null)?.fechaIda ?? null}
          />
        ) : c.estado === "convertida" && c.numero_contrato ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-600">
              Convertida en contrato <span className="font-mono font-medium text-gray-800">{c.numero_contrato}</span>.
            </p>
            <Link href={`/dashboard/contratos/${encodeURIComponent(c.numero_contrato)}`}>
              <Button style={{ backgroundColor: "var(--brand-primary)" }}>Ver contrato →</Button>
            </Link>
          </div>
        ) : (
          <p className="text-sm text-gray-500">Cotización descartada.</p>
        )}
      </div>
    </div>
  );
}
