import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatMoneda, formatFechaLarga } from "@/lib/utils";
import { cobroDeVenta } from "@/lib/finanzas/cobro";
import { identidadDe } from "@/lib/contrato/identidad";
import { AvisoContratoCambio } from "./AvisoContratoCambio";
import { ConfirmacionPagoPendiente } from "./ConfirmacionPagoPendiente";
import { ObligacionesPrevistasPanel, type ObligacionPrevista } from "@/components/contrato/ObligacionesPrevistasPanel";
import { trmComun } from "@/lib/finanzas/costoProvisional";
import { createAdminClient } from "@/lib/supabase/admin";
import { ShareButtons } from "./ShareButtons";
import { permisosComisionContrato } from "@/lib/finanzas/comisionB2B";
import { GestionTabs } from "./GestionTabs";
import { EstanciaContratoBloque } from "@/components/contrato/EstanciaContratoBloque";
import { EstadoVenta } from "./EstadoVenta";
import { EditarVentaForm } from "./EditarVentaForm";
import { ServiciosContratoEditor, type ServicioDispContrato } from "./ServiciosContratoEditor";
import { AdjuntosContrato, type Adjunto } from "./AdjuntosContrato";
import { VouchersPanel, type VoucherRow } from "./VouchersPanel";
import { SolicitudesProveedorSeccion } from "./SolicitudesProveedorSeccion";
import { type CuotaRow } from "./PlanCobroPanel";
import { EditarAsesorPasajeros, type PasajeroRow } from "./EditarAsesorPasajeros";
import { EliminarContrato } from "./EliminarContrato";
import { ContenidoContratoEditor } from "./ContenidoContratoEditor";
import { Eye, Plane } from "lucide-react";
import { ROLES_EDITOR_VUELOS_CONTRATO } from "@/lib/roles";
import { fiscalFromParams } from "@/lib/calc/finanzas";
import { sumarRetencionesPorCuenta } from "@/lib/finanzas/retenciones";
import CondicionesContratoPanel from "@/components/contrato/CondicionesContratoPanel";
import { cargarAcuerdoMinimo } from "@/lib/contrato/acuerdoMinimo";
import { contratosPagadosCompletos } from "@/lib/voucher/pagoCompleto";
import { MinimoConfirmacionPanel, type DetalleMinimo } from "./MinimoConfirmacionPanel";
import { resolverCondicionesContrato } from "@/lib/contrato/condicionesContrato";
import { OverrideRestriccionForm } from "./OverrideRestriccionForm";
import { SoportesPagoInterno, type SoporteInterno, type AvisoRechazo } from "./SoportesPagoInterno";
import { EvidenciaAliadoPanel } from "@/components/cotizacion/EvidenciaAliadoPanel";
import { cargarEvidenciaAliado, cotizacionesDeContrato } from "@/lib/cotizacion/evidenciaAliadoServidor";
import { desgloseNetoB2B, esVentaNetoDescontada } from "@/lib/finanzas/netoB2B";
import { netoTotalExigibleDeContrato } from "@/lib/contrato/netoContrato.server";

export const dynamic = "force-dynamic";

export default async function ContratoDetallePage({
  params,
  searchParams,
}: {
  params: Promise<{ numero: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const { numero: raw } = await params;
  // #106: enlaces directos desde Gestión de contratos (?tab=cartera|comisiones|facturacion…). GestionTabs lo valida contra sus pestañas visibles.
  const tabInicial = (await searchParams)?.tab;
  const numero = decodeURIComponent(raw);
  const sb = await createClient();

  const { data: { user } } = await sb.auth.getUser();
  const { data: perfil } = user
    ? await sb.from("usuarios").select("rol").eq("id", user.id).single()
    : { data: null };
  const verFinanzas = ["superadmin", "gerencia", "administracion", "operaciones"].includes(perfil?.rol ?? "");
  const esSuperadmin = perfil?.rol === "superadmin";

  // ¿Este contrato es MÍO? Se le pregunta a la base con la MISMA función que
  // usan las policies (`soy_asesor_del_contrato`), no se reimplementa aquí: si
  // algún día cambia la regla de propiedad, cambia en un solo lugar y la
  // pantalla la sigue. Deliberadamente NO se deduce de `share_token` (que la
  // vista entrega solo al dueño) ni comparando `venta.asesor` con el nombre del
  // perfil: lo primero convierte un dato de presentación en control de acceso,
  // y lo segundo es comparación de texto libre — homónimos, tildes y los
  // nombres en mayúsculas del importador de minorista la hacen poco fiable.
  // Es SECURITY DEFINER y devuelve solo un booleano sobre uno mismo.
  const { data: esAsesorDelContrato } = await sb.rpc("soy_asesor_del_contrato", { num: numero });

  // Un asesor consulta los contratos de toda su agencia (regla de negocio de la
  // migración 147) pero solo GESTIONA los suyos. Los roles administrativos
  // conservan su operación completa.
  const puedeEditar = verFinanzas || esAsesorDelContrato === true;
  // Comisiones B2B (#38): las ven los roles con lectura por tenant (control_vuelo
  // no); `venta` registra la de SU contrato; borrar solo gestión. La base lo
  // vuelve a exigir (RLS + registrar_comision_b2b_manual).
  const permisosComision = permisosComisionContrato(perfil?.rol, esAsesorDelContrato === true);
  const soloLectura = !puedeEditar;

  const [
    { data: venta },
    { data: abonos },
    { data: cxp },
    { data: b2b },
    { data: facturas },
    { data: asesores },
    { data: formasPagoRows },
    { data: adjuntos },
    { data: vouchers },
    { data: cuotas },
    { data: pasajerosC },
    { data: asesoresVenta },
    { data: destinos },
    { data: proveedoresCatalogo },
    { data: aliadosCatalogo },
    { data: contratoCondiciones },
    { data: overridesCondiciones },
  ] = await Promise.all([
    // Migración 144: quien NO tiene acceso financiero lee la vista sin
    // columnas de costo. El rol `venta` ya no puede leer la tabla base — ese
    // es el candado real; esto solo es la consulta que sí le funciona.
    (verFinanzas
      ? sb.from("ventas").select("*").eq("numero_contrato", numero).single()
      : sb.from("ventas_basica").select("*").eq("numero_contrato", numero).single()),
    // Detalle de pagos SOLO de contratos propios (o de un rol contable): la
    // policy de la migración 148 exige `soy_asesor_del_contrato`. En un
    // contrato ajeno esta consulta devuelve vacío por RLS; el total sale del
    // resumen de abajo.
    (puedeEditar
      ? sb.from("abonos").select("id, valor_abono, forma_pago, referencia, fecha_abono, trm, monto_cop, moneda_pago").eq("numero_contrato", numero).order("fecha_abono", { ascending: false })
      : Promise.resolve({ data: [] as Pick<Database["public"]["Tables"]["abonos"]["Row"], "id" | "valor_abono" | "forma_pago" | "referencia" | "fecha_abono" | "trm" | "monto_cop" | "moneda_pago">[] })),
    sb.from("cuentas_por_pagar").select("*").eq("numero_contrato", numero).order("id"),
    sb.from("aliados_b2b").select("*").eq("numero_contrato", numero).order("id"),
    sb.from("facturacion").select("*").eq("numero_contrato", numero).order("id"),
    sb.from("asesores").select("nombre, email, pct_comision_base"),
    sb.from("formas_pago").select("nombre").order("orden"),
    sb.from("contrato_adjuntos").select("id, tipo, nombre, path, size_bytes, subido_por, created_at").eq("numero_contrato", numero).order("created_at", { ascending: false }),
    sb.from("vouchers").select("id, tipo, proveedor, share_token, contenido, revision, actualizado_en, estado").eq("numero_contrato", numero).order("id"),
    sb.from("cuotas").select("id, orden, tipo, fecha_limite, monto").eq("numero_contrato", numero).order("orden"),
    sb.from("contrato_pasajeros").select("id, nombre, tipo_id, identificacion, fecha_nacimiento, es_infante, responsable_id").eq("numero_contrato", numero).order("orden"),
    sb.from("usuarios").select("nombre, email").eq("rol", "venta").eq("activo", true).order("nombre"),
    sb.from("destinos").select("id, nombre, codigo_iata").order("nombre"),
    sb.from("proveedores").select("nombre").order("nombre"),
    sb.from("aliados").select("id, nombre, nit, tipo, pct_comision, aplica_retencion, pct_retencion").order("nombre"),
    // Condiciones PERMANENTES del contrato (migración 164, Commit 6) — mismo
    // criterio de visibilidad que el resto del contrato (`puede_ver_contrato`).
    // Ausente en contratos históricos previos a esta migración: llega vacío,
    // el panel/PDF simplemente no muestran sección (nunca inventan restricción).
    sb.from("contrato_condiciones").select("*").eq("numero_contrato", numero).order("orden"),
    sb.from("restriccion_overrides").select("*").eq("numero_contrato", numero).order("creado_en"),
  ]);

  // Contenido del contrato (hoteles/vuelos/ítems/servicios) para el editor de
  // superadmin. Los contratos migrados llegan sin nada de esto, así que casi
  // siempre vienen vacíos: el editor es justo para poder completarlos.
  //
  // Solo se consulta si quien mira es superadmin, que es el único que ve el
  // editor (más abajo, `{esSuperadmin && <ContenidoContratoEditor .../>}`).
  // Antes se pedía siempre: para un asesor `contrato_servicios` ya devolvía
  // vacío por RLS (tiene el costo neto) y desde la 148 `contrato_vuelos`
  // también — cuatro consultas cuyo resultado nadie llegaba a mostrar.
  const [{ data: itemsC }, { data: hotelesC }, { data: vuelosC }, { data: serviciosC }] = esSuperadmin
    ? await Promise.all([
        sb.from("contrato_items").select("descripcion, adultos, ninos, tarifa_adulto, tarifa_nino, modo_precio, valor_total").eq("numero_contrato", numero).order("orden"),
        sb.from("contrato_hoteles").select("nombre, categoria, proveedor, ciudad, alimentacion, acomodacion, detalle_acomodacion, fecha_ingreso, fecha_salida").eq("numero_contrato", numero).order("orden"),
        sb.from("contrato_vuelos").select("aerolinea, record, direccion, origen_codigo, destino_codigo, numero_vuelo, fecha_salida, hora_salida, hora_llegada, servicios").eq("numero_contrato", numero).order("orden"),
        // 262/264: las líneas de traslado por alcance (de la conversión) no se editan aquí; sin la 262 la columna no existe y se leen todas.
        (async () => {
          const r = await sb.from("contrato_servicios").select("tipo, descripcion, proveedor, costo").eq("numero_contrato", numero).is("alcance_traslado", null).order("orden");
          return r.error?.code === "42703" ? sb.from("contrato_servicios").select("tipo, descripcion, proveedor, costo").eq("numero_contrato", numero).order("orden") : r;
        })(),
      ])
    : [{ data: null }, { data: null }, { data: null }, { data: null }];
  const formasPago = (formasPagoRows ?? []).map((f) => f.nombre);

  // #37/#40 (Codex F3): el enlace al editor operativo del vuelo se decide con LA MISMA vista que lista y abre el editor (`ventas_vuelo_sistema`: acceso por rol/tenant + evidencia aérea
  // de la 335). Solo se pide la llave (nunca costos) y solo a los roles editores; `venta` no la consulta. Si la lectura falla no se muestra el enlace (el editor lo diría igual).
  const puedeAbrirEditorVuelos = !!perfil?.rol && (ROLES_EDITOR_VUELOS_CONTRATO as readonly string[]).includes(perfil.rol);
  const { data: filaVueloSistema } = puedeAbrirEditorVuelos
    ? await sb.from("ventas_vuelo_sistema").select("numero_contrato").eq("numero_contrato", numero).maybeSingle()
    : { data: null };
  const enlaceEditorVuelos = !!filaVueloSistema?.numero_contrato;

  // Ítems de las facturas del contrato, agrupados por factura.
  const facturaIds = (facturas ?? []).map((f) => f.id);
  const itemsPorFactura: Record<number, { descripcion: string | null; valor: number; gravable: boolean }[]> = {};
  if (facturaIds.length) {
    const { data: fItems } = await sb
      .from("factura_items")
      .select("factura_id, descripcion, valor, gravable, orden")
      .in("factura_id", facturaIds)
      .order("orden");
    for (const it of fItems ?? []) {
      (itemsPorFactura[it.factura_id] ??= []).push({ descripcion: it.descripcion, valor: it.valor, gravable: it.gravable });
    }
  }
  const facturasConItems = (facturas ?? []).map((f) => ({ ...f, items: itemsPorFactura[f.id] ?? [] }));

  // Retenciones practicadas por CxP (se descuentan del saldo, igual que un abono).
  const cxpIds = (cxp ?? []).map((c) => c.id);
  const [{ data: retenciones }, { data: pagosCxp }] = cxpIds.length
    ? await Promise.all([
        sb.from("retenciones_cxp").select("cuenta_por_pagar_id, valor").in("cuenta_por_pagar_id", cxpIds),
        sb.from("cxp_pagos").select("id, cuenta_por_pagar_id, fecha, valor, trm").in("cuenta_por_pagar_id", cxpIds).order("fecha").order("id"),
      ])
    : [{ data: [] }, { data: [] }];
  const retenidoPorCuenta = sumarRetencionesPorCuenta(
    (retenciones ?? []).map((r) => ({ cuenta_por_pagar_id: r.cuenta_por_pagar_id as number, valor: Number(r.valor) || 0 }))
  );
  const pagosPorCuenta = new Map<number, { id: number; fecha: string; valor: number; trm: number | null }[]>();
  for (const p of pagosCxp ?? []) {
    const arr = pagosPorCuenta.get(p.cuenta_por_pagar_id) ?? [];
    arr.push({ id: p.id, fecha: p.fecha, valor: Number(p.valor) || 0, trm: p.trm });
    pagosPorCuenta.set(p.cuenta_por_pagar_id, arr);
  }
  const cxpConRetencion = (cxp ?? []).map((c) => ({
    ...c,
    retenido: retenidoPorCuenta[c.id] ?? 0,
    pagos: pagosPorCuenta.get(c.id) ?? [],
  }));

  const { data: paramsRows } = await sb.from("parametros_tributarios").select("parametro, valor");
  const fiscal = fiscalFromParams(paramsRows ?? []);

  if (!venta) notFound();
  // #75: la identidad sale de la MISMA fila que se acaba de leer (`select("*")` de ventas / ventas_basica incluye contrato_uid); se pasa a cada componente.
  const identidad = identidadDe(venta.numero_contrato, venta.contrato_uid);

  // 288 (#75): en un contrato PENDIENTE se distingue lo PREVISTO de lo exigible y se avisa si los abonos ya cubren el mínimo pero la confirmación quedó pendiente.
  // Las previstas llevan costos: solo las ve quien ya ve finanzas. Antes de aplicar la 288 estas lecturas no devuelven nada y la ficha queda como siempre.
  let previstas: ObligacionPrevista[] = [];
  let confirmacionPendiente = false;
  let detalleMinimo: DetalleMinimo | null = null;
  if (venta.estado === "pendiente" && verFinanzas) {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const { data: pv } = await createAdminClient().from("contrato_obligaciones_previstas").select("clave, payload").eq("numero_contrato", numero).eq("clase", "cxp").is("materializada_en", null).order("id");
      previstas = (pv ?? []).map((r) => {
        const pl = (r.payload ?? {}) as Record<string, unknown>;
        return { clave: r.clave, servicio: (pl.servicio as string) ?? null, proveedor: (pl.proveedor as string) ?? null, tipo_proveedor: (pl.tipo_proveedor as string) ?? null, valor_total: Number(pl.valor_total) || 0, moneda: (pl.moneda as string) ?? null, trm_costo: pl.trm_costo == null ? null : Number(pl.trm_costo), valor_cop_costo: pl.valor_cop_costo == null ? null : Number(pl.valor_cop_costo) };
      });
    }
    const { data: ec } = await sb.rpc("estado_confirmacion_pago", { p_numero: numero });
    confirmacionPendiente = (ec as { confirmacion_pendiente?: boolean } | null)?.confirmacion_pendiente === true;
    // #53 (307): el mínimo vigente (regla, importe, pagado) lo calcula la base con la MISMA regla que confirma; sin detalle (RLS o base sin la 307) no se pinta el panel.
    const d = (ec as { detalle?: { regla?: string; minimo?: number | string; moneda?: string; pagado?: number | string; alcanza?: boolean; acuerdo_tipo?: string } } | null)?.detalle;
    if (d && (d.regla === "acuerdo" || d.regla === "condicion_congelada" || d.regla === "legacy_pct")) {
      detalleMinimo = {
        regla: d.regla, minimo: Number(d.minimo) || 0, moneda: d.moneda === "USD" ? "USD" : "COP", pagado: Number(d.pagado) || 0, alcanza: d.alcanza === true,
        acuerdoTipo: d.acuerdo_tipo === "total" || d.acuerdo_tipo === "porcentaje" || d.acuerdo_tipo === "importe" ? d.acuerdo_tipo : null,
      };
    }
  }

  // NETA-06: TRM de costos del contrato — provisional mientras esté pendiente (previstas), congelada al confirmar (cuentas por pagar). Nunca se infiere: sin obligaciones en USD con TRM, null.
  const cxpPaso = (cxp ?? []) as { moneda?: string | null; valor_total: number; trm_costo?: number | null; valor_cop_costo?: number | null }[];
  const trmPrevistaComun = trmComun(previstas.map((f) => ({ moneda: f.moneda, valor: f.valor_total, trm: f.trm_costo ?? null, valorCop: f.valor_cop_costo ?? null })));
  const trmCostos: { trm: number; fase: "provisional" | "congelada" } | null = venta.estado === "pendiente"
    ? (trmPrevistaComun != null ? { trm: trmPrevistaComun, fase: "provisional" } : null)
    : (() => { const t = trmComun(cxpPaso.map((c) => ({ moneda: c.moneda, valor: Number(c.valor_total), trm: c.trm_costo ?? null, valorCop: c.valor_cop_costo ?? null }))); return t != null ? { trm: t, fase: "congelada" } : null; })();

  // Datos financieros del contrato (costos, impuesto). Solo existen si quien
  // mira tiene acceso financiero: la consulta de arriba trae la vista
  // `ventas_basica` para los demás, que NO incluye estas columnas. Se separa en
  // su propia variable para que TypeScript impida leerlas por descuido — si un
  // día alguien las pinta sin gate, el build falla en vez de filtrarlas.
  // Soportes de pago del aliado (#86). La RLS de la tabla (migración 281) decide qué filas ve cada persona; no se deduce nada por rol aquí.
  const soportesPago = puedeEditar
    ? ((await sb.from("contrato_soportes_pago")
        .select("id, nombre_original, mime, size_bytes, subido_en, vigente, motivo_retiro, retirado_en, retirado_por, nota_retiro, reemplaza_id, corrige_id, abono_id")
        .eq("numero_contrato", numero).is("archivado_en", null).order("id", { ascending: false })).data ?? []) as SoporteInterno[]
    : [];
  // S339-02 (345) / 354: estado del correo al aliado por cada rechazo (la RLS lo deja ver solo a quien puede rechazar) y nombre de quien rechazó.
  // 354: se lee por `contrato_uid` (NUNCA por `numero_contrato_al_rechazar`, que es solo una etiqueta histórica y se puede reutilizar #75/287)
  // para que el aviso siga siendo visible/reintentable aunque el aliado ya haya eliminado el soporte rechazado (soporte_id queda en NULL), y
  // para que un contrato NUEVO que reutilice este mismo DTM nunca muestre el aviso de rechazo de un contrato VIEJO y distinto. Sin
  // `contrato_uid` propio (venta muy vieja, previa a la 284) no se puede filtrar con seguridad — se muestra vacío en vez de adivinar por texto.
  const avisosRechazo: Record<number, AvisoRechazo> = {};
  const avisosHuerfanos: AvisoRechazo[] = [];
  const nombresRechazo: Record<string, string> = {};
  if (puedeEditar && venta.contrato_uid) {
    const { data: av } = await sb.from("soporte_rechazo_aviso").select("id, soporte_id, estado, intentos, error, nombre_original, motivo, creado_en").eq("contrato_uid", venta.contrato_uid);
    for (const a of av ?? []) {
      const fila: AvisoRechazo = { avisoId: a.id, estado: a.estado, intentos: a.intentos, error: a.error, nombreOriginal: a.nombre_original, motivo: a.motivo, creadoEn: a.creado_en };
      if (a.soporte_id != null) avisosRechazo[a.soporte_id] = fila; else avisosHuerfanos.push(fila);
    }
    const quienes = [...new Set(soportesPago.filter((s) => s.motivo_retiro === "rechazo" && s.retirado_por).map((s) => s.retirado_por as string))];
    if (verFinanzas && quienes.length > 0) {
      const { data: us } = await createAdminClient().from("usuarios").select("id, nombre").in("id", quienes); // identidad:n/a — solo lectura de nombres
      for (const u of us ?? []) nombresRechazo[u.id] = u.nombre ?? "";
    }
  }
  // O-3: evidencia que el aliado adjuntó a la COTIZACIÓN de origen, para verla ANTES de registrar un abono (no es un pago). La RLS de `cotizacion_evidencias` decide quién la ve.
  const evidenciaPrevia = puedeEditar ? await cargarEvidenciaAliado(sb, await cotizacionesDeContrato(sb, numero)) : { evidencias: [], codigos: {} };
  const fin = verFinanzas
    ? (venta as Database["public"]["Tables"]["ventas"]["Row"])
    : null;
  // #30: ¿contrato B2B vendido en NETO? Con acceso financiero sale de la fila;
  // sin él (asesor `venta`, que lee `ventas_basica`), de la frontera
  // service-role — solo cuando hace falta (editor de servicios visible) y
  // después de que la RLS ya autorizó este contrato.
  const esNeto = fin
    ? esVentaNetoDescontada(fin)
    : venta.estado === "pendiente" && puedeEditar
      ? (await netoTotalExigibleDeContrato(numero)) != null
      : false;

  // Servicios del paquete (para editar los add-ons de un contrato PENDIENTE).
  let serviciosDisp: ServicioDispContrato[] = [];
  let seleccionServicios: number[] = [];
  if (venta.estado === "pendiente" && venta.paquete_armado_id) {
    const [{ data: servFilas }, { data: itemsServ }] = await Promise.all([
      sb.from("tarifario_resultado_publicable").select("servicio_id, servicio_nombre, tipo_tarifa, pax_desde, pax_hasta, precio_pvp").eq("paquete_id", venta.paquete_armado_id).eq("modulo", "servicios"),
      sb.from("contrato_items").select("descripcion").eq("numero_contrato", numero),
    ]);
    const map = new Map<number, ServicioDispContrato>();
    for (const r of servFilas ?? []) {
      if (r.servicio_id == null) continue;
      let s = map.get(r.servicio_id);
      if (!s) { s = { servicioId: r.servicio_id, nombre: r.servicio_nombre ?? "—", modo: r.tipo_tarifa === "grupo" ? "grupo" : "persona", personaPvp: null, grupos: [] }; map.set(r.servicio_id, s); }
      if (s.modo === "grupo") s.grupos.push({ pax_desde: r.pax_desde ?? 1, pax_hasta: r.pax_hasta ?? 1, precio: r.precio_pvp });
      else s.personaPvp = r.precio_pvp;
    }
    serviciosDisp = [...map.values()];
    const nombresSel = new Set((itemsServ ?? []).filter((it) => it.descripcion?.startsWith("Servicio · ")).map((it) => it.descripcion!.replace(/^Servicio · /, "")));
    seleccionServicios = serviciosDisp.filter((s) => nombresSel.has(s.nombre)).map((s) => s.servicioId);
  }

  // Saldo en modo solo lectura: el asesor que cubre a un colega necesita saber
  // cuánto ha pagado el cliente, no CÓMO lo pagó. `abonos_resumen` es una vista
  // agregada — solo número de contrato y total —, así que no hay forma de pago,
  // referencia bancaria ni comprobante que pudieran llegar de más.
  const { data: resumenAbonos } = puedeEditar
    ? { data: null }
    : await sb.from("abonos_resumen").select("total_pagado").eq("numero_contrato", numero).maybeSingle();

  const totalPagado = puedeEditar
    ? (abonos ?? []).reduce((s, a) => s + (a.valor_abono ?? 0), 0)
    : Number(resumenAbonos?.total_pagado ?? 0);
  // 235 (#90 F): abonos y saldo se llevan en la MONEDA DE COBRO. Casi siempre es la de la oferta; si se eligió la otra, el total es el convertido y
  // congelado al contratar (la oferta, el precio de venta y los costos no cambian).
  const cobro = cobroDeVenta(venta);
  const saldo = Math.max(cobro.total - totalPagado, 0);
  // #53 (307): ¿el aliado ya puede abrir los vouchers? Criterio único de la base (moneda de cobro y tolerancia); solo se consulta si hay vouchers. null = no verificable.
  const pagadosVoucher = (vouchers ?? []).length > 0 ? await contratosPagadosCompletos([numero]) : null;
  const pagoCompletoVoucher: boolean | null = pagadosVoucher ? pagadosVoucher.has(numero) : null;
  const notaCobro = cobro.convertido
    ? `Oferta en ${cobro.monedaOferta}: ${formatMoneda(cobro.precioOferta, cobro.monedaOferta)}. Se cobra en ${cobro.moneda}: ${formatMoneda(cobro.total, cobro.moneda)}, convertido una sola vez con TRM ${cobro.trm} al contratar; no cambia.`
    : null;

  // Condiciones PERMANENTES del contrato — mismo resolver que usa el PDF
  // (ContratoDocumento.tsx), así que lo que ve el asesor aquí es exactamente
  // lo que trae el documento descargable.
  // #53 (307): el mínimo vigente lo fija el acuerdo de superadmin (si hay); NETO y PVP se resuelven igual. Lectura de servidor, ya autorizado el contrato.
  const acuerdoMinimo = await cargarAcuerdoMinimo(numero);
  const condicionesResueltas = resolverCondicionesContrato(
    (contratoCondiciones ?? []) as unknown as Parameters<typeof resolverCondicionesContrato>[0],
    (overridesCondiciones ?? []) as unknown as Parameters<typeof resolverCondicionesContrato>[1],
    { monedaContrato: cobro.moneda, precioVenta: cobro.total, fechaViaje: venta.fecha_salida, acuerdo: acuerdoMinimo.estado === "acuerdo" ? acuerdoMinimo.acuerdo : null, minimoNoVerificable: acuerdoMinimo.estado === "error" },
  );

  // Formulario de excepción por fila restringida, YA ARMADO aquí (Server
  // Component, con `numero_contrato` + la Server Action) — se le pasa a
  // `CondicionesContratoPanel` (Client) como elementos indexados por id, NUNCA
  // como función: React/Next no permite pasar funciones de un Server Component
  // a un Client Component salvo que sean Server Actions ("Functions cannot be
  // passed directly to Client Components..."), y eso rompía la ficha del
  // contrato para TODOS los contratos, siempre (no solo los que tienen una
  // fila restringida) porque la prop se serializaba en cada render.
  const overridesPorLinea: Record<number, React.ReactNode> = {};
  if (esSuperadmin) {
    for (const l of condicionesResueltas.filas) {
      if (l.esRestringidaEfectiva) {
        overridesPorLinea[l.id] = (
          <OverrideRestriccionForm
            identidad={identidad}
            numeroContrato={numero}
            contratoCondicionId={l.id}
            restriccion={l.restriccion}
          />
        );
      }
    }
  }

  // #88: foto de la estancia de un programa por hotel y vigencia (sin netos; la RLS decide quién la ve).
  const { data: estanciaPrograma } = await sb.from("contrato_programa_estancia").select("*").eq("numero_contrato", numero).maybeSingle();

  // Buscar el % de comisión del asesor (por email o por nombre de firma)
  const asesorNombre = venta.asesor_firma_nombre ?? venta.asesor ?? "";
  const asesorRow = (asesores ?? []).find(
    (a) => a.email === venta.asesor || a.nombre === asesorNombre
  );
  const asesorPct = asesorRow?.pct_comision_base ?? 0.08;

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-8">
      <AvisoContratoCambio numero={venta.numero_contrato} uid={venta.contrato_uid ?? null} />
      {confirmacionPendiente && <div className="mt-3"><ConfirmacionPagoPendiente numero={venta.numero_contrato} identidad={identidad} /></div>}
      {previstas.length > 0 && <div className="mt-3"><ObligacionesPrevistasPanel filas={previstas} numero={venta.numero_contrato} identidad={identidad} puedeEditarTrm={verFinanzas} /></div>}
      <Link href="/dashboard/contratos" className="text-sm text-gray-400 hover:text-gray-600">
        ← Contratos
      </Link>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-semibold text-gray-900">{venta.numero_contrato}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {venta.cliente} · {venta.destino ?? "—"} · Viaje {formatFechaLarga(venta.fecha_salida)}
          </p>
          {venta.titular_nombre && (
            <p className="mt-0.5 text-xs text-gray-500" data-testid="ficha-contrato-titular">Cliente: aliado · Titular de la reserva: {venta.titular_nombre}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <EstadoVenta identidad={identidad} numero={venta.numero_contrato} estado={venta.estado} plazo={venta.plazo} puedeConfirmar={verFinanzas} />
            {/* Trazabilidad venta → empaquetado (revisión de PR #268, defecto 4):
                el vuelo de este contrato vino de una tarifa de Sistema, no de un
                bloqueo negociado — navega directo al Empaquetado de origen. */}
            {venta.empaquetado_ref_id != null && (
              <Link
                href={`/dashboard/vuelos/empaquetados/${venta.empaquetado_ref_id}`}
                className="text-xs font-medium text-[#1D7C9A] hover:underline"
              >
                Ver empaquetado de origen →
              </Link>
            )}
            {/* #40: el record del vuelo se registra DESPUÉS desde el contrato (editor operativo; solo toca los tramos de ESTE contrato, nunca la Promoción de origen). */}
            {enlaceEditorVuelos && (
              <Link
                href={`/dashboard/vuelos/contrato/${encodeURIComponent(venta.numero_contrato)}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D7C9A] hover:underline"
                data-testid="enlace-editor-vuelos"
              >
                <Plane size={12} aria-hidden /> Registrar o editar vuelo y record →
              </Link>
            )}
          </div>
        </div>
        {/* En solo lectura el documento sale incompleto por RLS (sin pasajeros,
            sin dirección del cliente, sin datos de firma), así que no se ofrece
            como "el contrato": se rotula por lo que de verdad es. */}
        <Link href={`/contrato/${encodeURIComponent(numero)}`} target="_blank">
          <Button style={{ backgroundColor: soloLectura ? "#6b7280" : "var(--brand-primary)" }}>
            {soloLectura ? "Vista comercial →" : "Ver / Imprimir contrato →"}
          </Button>
        </Link>
      </div>

      {/* Aviso de solo lectura. Va arriba del todo para que el asesor entienda
          por qué no ve los controles de siempre, en vez de creer que la
          pantalla se dañó. */}
      {soloLectura && (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <Eye className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm text-amber-900">
            <p className="font-semibold">Solo lectura — contrato de otro asesor</p>
            <p className="mt-0.5 text-amber-800">
              Puedes consultar la información comercial para atender al cliente. La gestión
              (abonos, adjuntos, pasajeros y vouchers) la hace {venta.asesor ?? "el asesor del contrato"}.
            </p>
          </div>
        </div>
      )}

      {/* Totales */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl p-4 text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
          <div className="text-xs opacity-80">{cobro.convertido ? "Total a cobrar" : "Precio de venta"}{cobro.moneda !== "COP" ? ` (${cobro.moneda})` : ""}</div>
          <div className="text-xl font-bold">{formatMoneda(cobro.total, cobro.moneda)}</div>
          {cobro.convertido && <div className="mt-1 text-[11px] opacity-80" data-testid="oferta-original">Oferta: {formatMoneda(cobro.precioOferta, cobro.monedaOferta)}</div>}
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="text-xs text-gray-400">Total pagado</div>
          <div className="text-xl font-bold" style={{ color: "var(--brand-success)" }}>{formatMoneda(totalPagado, cobro.moneda)}</div>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <div className="text-xs text-gray-400">Saldo pendiente</div>
          <div className="text-xl font-bold text-gray-800">{formatMoneda(saldo, cobro.moneda)}</div>
        </div>
      </div>

      {estanciaPrograma && (
        <div className="mt-4">
          <EstanciaContratoBloque estancia={estanciaPrograma} />
        </div>
      )}

      {detalleMinimo && <MinimoConfirmacionPanel numero={venta.numero_contrato} identidad={identidad} detalle={detalleMinimo} puedeEditar={esSuperadmin} />}

      <CondicionesContratoPanel
        resuelto={condicionesResueltas}
        puedeAutorizarExcepcion={esSuperadmin}
        overridesPorLinea={overridesPorLinea}
      />

      {/* Editar datos del contrato. Solo para quien de verdad puede: la policy
          de UPDATE sobre `ventas` excluye al rol `venta`, así que mostrarle el
          formulario solo servía para que guardar le fallara con un error de
          RLS. Además `cliente_direccion` y `observaciones` salieron de la vista
          `ventas_basica` en la migración 147 (datos sensibles), así que ni
          siquiera podría precargarlos. */}
      {fin && (
        <EditarVentaForm
          identidad={identidad}
          numero={venta.numero_contrato}
          inicial={{
            cliente: venta.cliente ?? "",
            clienteDocumento: venta.cliente_documento ?? "",
            clienteTipoDocumento: fin.cliente_tipo_documento ?? "",
            clienteTelefono: venta.cliente_telefono ?? "",
            clienteEmail: venta.cliente_email ?? "",
            clienteDireccion: fin.cliente_direccion ?? "",
            destino: venta.destino ?? "",
            fechaSalida: venta.fecha_salida ?? "",
            fechaRegreso: venta.fecha_regreso ?? "",
            plazo: venta.plazo ?? "",
            tipoAsesor: venta.tipo_asesor ?? "interno",
            agenciaNombre: venta.agencia_nombre ?? "",
            agenciaAsesor: venta.agencia_asesor ?? "",
            freelanceNombre: venta.freelance_nombre ?? "",
            asesorNombre: venta.asesor_firma_nombre ?? "",
            planNombre: venta.plan_nombre ?? "",
            observaciones: fin.observaciones ?? "",
            precioVenta: String(venta.precio_venta ?? 0),
            pax: String(venta.pax ?? 1),
          }}
          destinos={destinos ?? []}
          modalidadNeto={esVentaNetoDescontada(fin)}
        />
      )}

      {/* Servicios adicionales (solo contrato pendiente, y solo quien gestiona) */}
      {venta.estado === "pendiente" && puedeEditar && esNeto && (
        <section className="mt-5 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">
          Contrato vendido en NETO: los servicios no se cambian después de emitido, porque el precio quedaría
          descuadrado de la comisión ya descontada al aliado.
        </section>
      )}
      {venta.estado === "pendiente" && puedeEditar && !esNeto && (
        <ServiciosContratoEditor
          identidad={identidad}
          numero={venta.numero_contrato}
          pax={venta.pax ?? 0}
          serviciosDisp={serviciosDisp}
          moneda={(venta as { moneda?: string | null }).moneda ?? "COP"}
          seleccionInicial={seleccionServicios}
        />
      )}

      {/* Compartir */}
      <div className="mt-5 rounded-xl border border-gray-200 bg-white p-4">
        <p className="mb-2 text-sm font-semibold text-gray-700">Compartir con el cliente</p>
        {venta.share_token ? (
          <ShareButtons token={venta.share_token} numero={venta.numero_contrato} cliente={venta.cliente} />
        ) : (
          // Migración 147: el enlace público solo se entrega para el contrato
          // PROPIO. Con el token de un contrato ajeno se podía abrir
          // /c/[token], que es pública y muestra los pasajeros con su
          // documento y fecha de nacimiento.
          <p className="text-xs text-gray-400">El enlace para el cliente solo lo genera el asesor del contrato.</p>
        )}
      </div>

      {/* Flujo de la venta */}
      <EvidenciaAliadoPanel evidencias={evidenciaPrevia.evidencias} codigos={evidenciaPrevia.codigos} antesDe="registrar un abono" />

      <GestionTabs
        tabInicial={tabInicial}
        identidad={identidad}
        numero={numero}
        precioVenta={venta.precio_venta}
        impuesto={fin?.impuesto ?? 0}
        clienteNombre={venta.cliente ?? ""}
        clienteDocumento={venta.cliente_documento ?? ""}
        asesorNombre={asesorNombre}
        asesorPct={asesorPct}
        fiscal={fiscal}
        verFinanzas={verFinanzas}
        costos={{
          costo_hotel: fin?.costo_hotel ?? 0,
          costo_aereo: fin?.costo_aereo ?? 0,
          costo_receptivo: fin?.costo_receptivo ?? 0,
          costo_asistencia: fin?.costo_asistencia ?? 0,
          otros_costos: fin?.otros_costos ?? 0,
        }}
        abonos={abonos ?? []}
        cuotas={(cuotas ?? []) as unknown as CuotaRow[]}
        totalPagado={totalPagado}
        cuentasPorPagar={cxpConRetencion}
        comisionesB2B={b2b ?? []}
        comisionEstadoVenta={fin?.comision_estado ?? null}
        permisosComision={permisosComision}
        contratoB2B={venta.tipo_asesor === "agencia" || venta.tipo_asesor === "freelance"}
        aliadoContratoId={(venta.aliado_id as number | null) ?? null}
        facturas={facturasConItems}
        formasPago={formasPago}
        moneda={(venta.moneda as string) ?? "COP"}
        monedaCobro={cobro.moneda}
        trmCostos={trmCostos}
        totalCobro={cobro.total}
        notaCobro={notaCobro}
        proveedoresCatalogo={(proveedoresCatalogo ?? []).map((p) => p.nombre)}
        aliadosCatalogo={aliadosCatalogo ?? []}
        puedeEditar={puedeEditar}
      />

      <AdjuntosContrato identidad={identidad} numeroContrato={numero} adjuntos={(adjuntos ?? []) as Adjunto[]} puedeEditar={puedeEditar} />

      <SoportesPagoInterno soportes={soportesPago} abonos={(abonos ?? []).length} identidad={identidad} puedeRechazar={verFinanzas} avisos={avisosRechazo} avisosHuerfanos={avisosHuerfanos} nombres={nombresRechazo} />

      <EditarAsesorPasajeros
        identidad={identidad}
        numero={numero}
        asesores={asesoresVenta ?? []}
        asesorActual={venta.asesor_firma_nombre ?? venta.asesor ?? ""}
        puedeAsesor={verFinanzas}
        pasajeros={(pasajerosC ?? []) as unknown as PasajeroRow[]}
        fechaSalida={venta.fecha_salida}
        pax={venta.pax ?? 0}
        titularNombre={venta.titular_nombre ?? venta.cliente ?? ""}
        puedeEditar={puedeEditar}
      />

      <div id="vouchers" />
      <VouchersPanel
        identidad={identidad}
        numero={numero}
        vouchers={(vouchers ?? []) as unknown as VoucherRow[]}
        puedeGenerar={puedeEditar}
        pagoCompleto={pagoCompletoVoucher}
        destinos={destinos ?? []}
        puedeEditar={puedeEditar}
      />

      {/* #103: envío de la solicitud estructurada al proveedor por correo + seguimiento (entregada / respondió / decisión). Solo roles internos con acceso a operación. */}
      {puedeEditar && verFinanzas && (
        <SolicitudesProveedorSeccion numero={numero} identidad={identidad} />
      )}

      {esSuperadmin && (
        <ContenidoContratoEditor
          identidad={identidad}
          numero={numero}
          moneda={venta.moneda ?? "COP"}
          precioVenta={venta.precio_venta ?? 0}
          descuentoNeto={desgloseNetoB2B(fin)?.descuentoComision ?? null}
          items={(itemsC ?? []).map((i) => ({
            descripcion: i.descripcion ?? "", adultos: i.adultos ?? 0, ninos: i.ninos ?? 0,
            tarifaAdulto: i.tarifa_adulto ?? 0, tarifaNino: i.tarifa_nino ?? 0,
            modoPrecio: i.modo_precio ?? "por_persona", valorTotal: i.valor_total ?? null,
          }))}
          hoteles={(hotelesC ?? []).map((h) => ({
            nombre: h.nombre ?? "", categoria: h.categoria ?? "", proveedor: h.proveedor ?? "",
            ciudad: h.ciudad ?? "", alimentacion: h.alimentacion ?? "", acomodacion: h.acomodacion ?? "",
            detalleAcomodacion: h.detalle_acomodacion ?? "",
            fechaIngreso: h.fecha_ingreso ?? "", fechaSalida: h.fecha_salida ?? "",
          }))}
          vuelos={(vuelosC ?? []).map((v) => ({
            aerolinea: v.aerolinea ?? "", record: v.record ?? "", direccion: v.direccion ?? "",
            origenCodigo: v.origen_codigo ?? "", destinoCodigo: v.destino_codigo ?? "",
            numeroVuelo: v.numero_vuelo ?? "", fecha: v.fecha_salida ?? "",
            horaSalida: v.hora_salida ?? "", horaLlegada: v.hora_llegada ?? "", servicios: v.servicios ?? "",
          }))}
          servicios={(serviciosC ?? []).map((s) => ({
            tipo: s.tipo ?? "otro", descripcion: s.descripcion ?? "",
            proveedor: s.proveedor ?? "", costo: s.costo ?? 0,
          }))}
        />
      )}

      {esSuperadmin && <EliminarContrato numero={numero} identidad={identidad} />}
    </div>
  );
}
