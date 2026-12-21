// #461 — cotización personalizada de Programas (B2B, anónimo, interno): cableado de seguridad y reutilización. Pruebas de CÓDIGO FUENTE; la evidencia de comportamiento está en el arnés real `cotizaciones`.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ACC = leer("app/(dashboard)/dashboard/reservar/actions.ts");
const BLOQUE = ACC.slice(ACC.indexOf("COTIZACIÓN PERSONALIZADA DE PROGRAMAS"));
const MIG = leer("supabase/migrations/20260601000371_cotizacion_programa_interes.sql");

test("UN solo cálculo: la cotización corre el MISMO cuerpo de la reserva, solo con contexto externo en modo cotización y deteniéndose antes de numerar", () => {
  assert.match(ACC, /if \(externo && !vistaPrevia\?\.modoCotizacion\) return \{ ok: false, error: "Contexto externo no permitido\." \}/);
  assert.match(BLOQUE, /reservarProgramaInterno\(inp, flujoId, crearMedidor\("reservar_programa", flujoId\), crearEstadoFlujo\(\), captura, \{ sb: createAdminClient\(\)/);
  // el punto de captura está ANTES de numerar y de toda escritura
  const iCaptura = ACC.indexOf("if (vistaPrevia?.modoCotizacion) {");
  const iNumerar = ACC.indexOf("siguienteNumeroContrato(tenant)", iCaptura);
  assert.ok(iCaptura > 0 && iNumerar > iCaptura);
});

test("el actor sale de la SESIÓN en el servidor (aliado del portal, interno con permiso de ventas o anónimo); el navegador no manda aliado, tenant ni importes", () => {
  assert.match(BLOQUE, /resolverContextoPortal\(\)/);
  assert.match(BLOQUE, /puedeEscribir\("ventas", rol as never\)/);
  assert.ok(!/aliadoId: input\.aliadoId|input\.tenant|precioConfirmado: input/.test(BLOQUE), "ningún dato de identidad viene del input");
  assert.match(BLOQUE, /tipoAsesor: actor\.tipo === "aliado" \? actor\.rol : "interno"/);
});

test("la propiedad se guarda como en las cotizaciones del carrito (correo + ficha congelada del aliado); NO se escriben las columnas reservadas a la comparativa", () => {
  const insert = BLOQUE.slice(BLOQUE.indexOf("const fila = {"), BLOQUE.indexOf("const { data: row, error } = await admin.from(\"cotizaciones\")"));
  assert.ok(!/creado_por_id|propietario_id|aliado_id:/.test(insert.replace(/\/\/.*$/gm, "")), "el disparador f211 las rechaza (42501)");
  assert.match(BLOQUE, /origen: "aliado_directo"/);
  assert.match(BLOQUE, /tipo: "programa", modo: "simple"/);
});

test("vigencia: la regla EXISTENTE de las cotizaciones del carrito (resolverVigenciaCotizacion, 1 día, recortada a la salida); duplicado por clave de envío + huella", () => {
  assert.match(BLOQUE, /resolverVigenciaCot\(\{ hoy, fechaSalida: cot\.fechaIda, diasPorDefecto: 1 \}\)/);
  assert.match(BLOQUE, /clave_envio: input\.claveEnvio, huella_envio: huella, actor_envio: actorId/);
});

test("fuga: los mensajes de configuración interna NUNCA llegan a un visitante ni a un aliado; la vista al aliado solo trae SU comisión", () => {
  assert.match(BLOQUE, /actor\.tipo !== "interno" && MENSAJE_INTERNO\.test\(msg\)/);
  assert.match(BLOQUE, /if \(actor\.tipo === "aliado" && cot\.plan\) v\.aliado = \{ modoCompra: cot\.plan\.modoCompra, comision: cot\.plan\.comision, totalExigible: cot\.plan\.totalExigible, comisionEstado: cot\.plan\.comisionEstado \}/);
  const vista = BLOQUE.slice(BLOQUE.indexOf("function vistaClienteDe"), BLOQUE.indexOf("/** Vista previa de la cotización"));
  assert.ok(!/costo|margen|neto|ganancia|obligacion/i.test(vista.replace(/descripcion/g, "")), "la vista no lleva costos ni márgenes");
});

test("interés anónimo: una función atómica de la base (UNIQUE por cotización), solo service_role, avisa a usuarios internos activos (no a la lista fija de config_solicitudes) y no crea nada financiero", () => {
  assert.match(MIG, /cotizacion_id bigint not null unique references public\.cotizaciones/);
  assert.match(MIG, /grant execute on function public\.cotizacion_programa_registrar_interes\(bigint, text\) to service_role;/);
  assert.match(MIG, /revoke all on function public\.cotizacion_programa_registrar_interes\(bigint, text\) from public, anon, authenticated;/);
  assert.match(MIG, /r\.rol in \('superadmin', 'gerencia', 'administracion', 'operaciones', 'venta'\)/);
  assert.ok(!/config_solicitudes/.test(MIG.replace(/--.*$/gm, "")), "no usa la lista fija de correos");
  assert.ok(!/insert into public\.(ventas|abonos|cuentas_por_pagar|aliados_b2b)/i.test(MIG));
  assert.match(ACC, /admin\.rpc\("cotizacion_programa_registrar_interes"/);
});

test("el formulario de cotización oculta pasajeros, tipo de venta y TRM de costos, y guarda por la acción de cotización; el documento público de un programa ofrece «Me interesa» solo si está abierta", () => {
  const form = leer("app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx");
  assert.match(form, /const pideTrmCosto = !esCot &&/);
  assert.match(form, /if \(esCot\) return guardarCot\(\);/);
  assert.match(form, /<fieldset hidden=\{esCot\} className="rounded-xl border border-gray-200 p-4">\n        <legend className="px-1 text-sm font-semibold text-gray-700">Cliente<\/legend>/);
  const cot = leer("app/cot/[token]/page.tsx");
  assert.match(cot, /cot\.tipo === "programa" && cot\.estado === "abierta" && !cot\.numero_contrato/);
});

test("las páginas: la pública exige programa PUBLICADO con destino; la del aliado exige el portal activo; el aliado nunca llega a la reserva interna", () => {
  assert.match(leer("components/programas/PaginaCotizarPrograma.tsx"), /if \(!det \|\| !programaVisibleEnPublico\(det\.programa\)\) notFound\(\);/);
  assert.match(leer("app/portal/b2b/programas/[id]/cotizar/page.tsx"), /if \(ctx\.estado !== "ok"\) return <PortalGate ctx=\{ctx\} \/>;/);
  assert.match(leer("app/tarifario/programa/[id]/cotizar/page.tsx"), /redirect\(`\/portal\/b2b\/programas\/\$\{id\}\/cotizar`\)/);
  // #461 (corrección): un aliado que llega a "Reservar" (su acción real es cotizar) va DIRECTO al flujo de cotización, nunca a la vista previa de comisión
  // (que solo cubre 2 de 3 estructuras de precio y confundía "sin configurar" con "no soportada").
  assert.match(leer("app/tarifario/programa/[id]/reservar/page.tsx"), /redirect\(`\/portal\/b2b\/programas\/\$\{id\}\/cotizar`\)/);
  // El back-link del aliado vuelve a la ficha real del programa, no a esa vista previa de comisión.
  assert.match(leer("components/programas/PaginaCotizarPrograma.tsx"), /<Link href=\{`\/tarifario\/programa\/\$\{id\}`\}/);
});

test("conversión: la reserva interna de siempre (precio y comisión recalculados), precargada; si el precio cambió se exige reconfirmación expresa", () => {
  const form = leer("app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx");
  assert.match(form, /\(!!precarga\?\.cambio && !reconfirmado\)/);
  assert.match(ACC, /cotizacion_programa_reclamar/); // la validación y el vínculo son de la base (migración 372), ya no una marca posterior
  assert.match(leer("lib/programas/precargaCotizacion.server.ts"), /autorizaTenant\(await contextoCotizacion\(\), c\.tenant\)/);
});

// ── Ronda 13: la conversión es AUTORITATIVA, SERIALIZADA e IDEMPOTENTE (migración 372) y la 371 ya no reemplaza el CHECK de avisos por una lista fija ──
const MIG372 = leer("supabase/migrations/20260601000372_cotizacion_programa_conversion.sql");
const sinComentarios = (s: string) => s.replace(/^\s*--.*$/gm, "");

test("371: avisos_tipo_check se RECONSTRUYE desde la definición vigente (conserva cotizacion_publica, compra_por_vencer y todo tipo ya usado); no reemplaza por una lista fija", () => {
  const sql = sinComentarios(MIG);
  assert.ok(!/check\s*\(\s*tipo\s+in\s*\(/i.test(sql), "no debe volver a una lista fija de tipos");
  assert.match(sql, /substring\(v_def from 'ARRAY\\\[\(\.\*\)\\\]'\)/);
  assert.match(sql, /select array_agg\(distinct tipo\) from public\.avisos/);
  assert.match(sql, /interes_cotizacion_programa/);
  assert.match(sql, /371 ABORTADA/);
});

test("la conversión reclama la cotización ANTES de numerar y la vincula con el contrato ya creado; no queda un vínculo «best-effort» aparte", () => {
  const cuerpo = ACC.slice(ACC.indexOf("async function reservarProgramaInterno("));
  const iReclamo = cuerpo.indexOf('"cotizacion_programa_reclamar"');
  const iNumeracion = cuerpo.indexOf("siguienteNumeroContrato(tenant)", iReclamo);
  const iCerrar = cuerpo.indexOf('"cotizacion_programa_cerrar"');
  const iIdentidad = cuerpo.indexOf("const idc = identidadDe(numero, contratoUid);", iNumeracion);
  assert.ok(iReclamo > 0 && iNumeracion > iReclamo, "el reclamo va antes de numerar");
  assert.ok(iIdentidad > iNumeracion && iCerrar > iIdentidad, "el cierre va después de crear el contrato con su identidad");
  const envoltorio = ACC.slice(ACC.indexOf("export async function reservarPrograma("), ACC.indexOf("export async function terminosB2BPrograma"));
  assert.ok(!/from\("cotizaciones"\)\.update/.test(envoltorio), "el envoltorio ya no marca la cotización con el cliente de servicio");
  // el vínculo se cierra SOLO al terminar bien (antes de cada retorno exitoso) y un contrato revertido libera el reclamo
  assert.equal((cuerpo.match(/await vincularCotizacion\(\);\s+return \{ ok: true, numero, contratoUid/g) ?? []).length, 3, "los tres retornos exitosos cierran el vínculo");
  assert.match(cuerpo, /error_revertir_contrato[\s\S]{0,700}else \{\s+await liberarReclamo\(\);/, "un contrato revertido con éxito libera el reclamo");
  // todo retorno entre el reclamo y el contrato libera el reclamo
  const tramo = cuerpo.slice(iReclamo, iIdentidad);
  assert.ok((tramo.match(/await liberarReclamo\(\)/g) ?? []).length >= 5, "cada salida de error libera el reclamo");
});

test("la huella de la oferta se guarda al cotizar y se compara en la base al convertir; el precio cambiado exige la reconfirmación EXACTA del servidor", () => {
  assert.match(BLOQUE, /huellaOferta: huellaOfertaCotizacionPrograma\(/);
  assert.match(ACC, /p_huella_oferta: huella/);
  assert.match(ACC, /cambioPrecioCot && !precioCoincide\(input\.reconfirmaCambioCotizacion, precioVenta\)/);
  assert.match(ACC, /await liberarReclamo\(\);\s+return _rechazarValidacionPrograma\(\{ ok: false, error: "El precio o los términos cambiaron/);
  const form = leer("app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx");
  assert.match(form, /reconfirmaCambioCotizacion: precioConfirmado/);
});

test("372: reclamar/cerrar/liberar son SECURITY DEFINER con search_path fijo y solo las ejecuta service_role; la tabla de reclamos no es legible por la API", () => {
  const sql = sinComentarios(MIG372);
  for (const fn of ["cotizacion_programa_reclamar", "cotizacion_programa_cerrar", "cotizacion_programa_liberar"]) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\([\\s\\S]*?security definer\\s+set search_path = public, pg_temp`));
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated`));
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role`));
  }
  assert.match(sql, /alter table public\.cotizacion_programa_conversiones enable row level security/);
  assert.match(sql, /revoke all on public\.cotizacion_programa_conversiones from anon, authenticated, public/);
  // revalida BAJO el bloqueo de la fila
  assert.match(sql, /from public\.cotizaciones where id = p_cotizacion_id for update/);
  for (const cod of ["F4801", "F4803", "F4804", "F4805", "F4806", "F4807", "F4808", "F4809"]) assert.match(sql, new RegExp(cod));
});

test("372: «Solicitar contrato» avisa por PERMISO (no por la lista de correos) y los pasajeros del aliado admiten el tipo programa", () => {
  const sql = sinComentarios(MIG372);
  assert.ok(!/config_solicitudes/.test(sql));
  assert.match(sql, /r\.rol in \('superadmin', 'gerencia', 'administracion', 'operaciones', 'venta'\)/);
  assert.match(sql, /r\.activo is true/);
  assert.match(sql, /'programa'/);
  assert.match(leer("lib/portal/preparacionContrato.ts"), /tipo !== "programa"/);
});

test("el interés anónimo reutiliza el vínculo CRM del tarifario (mismo contacto, mismo origen B2C, mismo manejo de colisiones y logs)", () => {
  assert.match(BLOQUE, /datosContactoTarifario\(/);
  assert.match(BLOQUE, /origenContactoTarifario\(\{ asistida: false, aliadoAutenticado: false \}\)/);
  assert.match(BLOQUE, /codigoErrorContacto\(ec\)/);
  assert.match(BLOQUE, /p\.b2bAsistido \? null/, "una cotización de aliado no entra al CRM como cliente final");
});

test("la conversión precarga los pasajeros que preparó el aliado", () => {
  assert.match(leer("lib/programas/precargaCotizacion.server.ts"), /from\("cotizacion_pasajeros_aliado"\)\.select\("pasajeros"\)/);
  assert.match(leer("app/(dashboard)/dashboard/reservar/programa/[id]/ProgramaReservaForm.tsx"), /precarga\?\.pasajeros\?\.length/);
});

// ── Auditoría de la ronda 13: trabajo ACTIVO vs. contrato huérfano COMPLETO, y cerca del titular vencido (migración 373) ──
const MIG373 = leer("supabase/migrations/20260601000373_cotizacion_programa_reclamo_recuperacion.sql");

test("373: en `reclamar` el arrendamiento vigente se mira ANTES de tratar un encabezado como huérfano; solo la constancia de «completo» permite vincular", () => {
  const sql = sinComentarios(MIG373);
  const cuerpo = sql.slice(sql.indexOf("create or replace function public.cotizacion_programa_reclamar("), sql.indexOf("-- El titular declara") > 0 ? sql.indexOf("create or replace function public.cotizacion_programa_completar(") : undefined);
  const iVinculoCompleto = cuerpo.indexOf("v_num is not null and cv.completo_en is not null");
  const iEnCurso = cuerpo.indexOf("CONVERSION_EN_CURSO");
  const iRevisar = cuerpo.indexOf("CONVERSION_REVISAR");
  const iTomar = cuerpo.indexOf("'reemplazada'");
  assert.ok(iVinculoCompleto > 0 && iEnCurso > iVinculoCompleto && iRevisar > iEnCurso && iTomar > iRevisar, "orden: vínculo con constancia → en curso → revisar → tomar");
  // un encabezado sin constancia nunca se vincula: la única rama que actualiza `cotizaciones` exige completo_en
  assert.equal((cuerpo.match(/update public\.cotizaciones set estado = 'convertida'/g) ?? []).length, 1);
  assert.match(cuerpo, /if v_num is not null and cv\.completo_en is not null then\s+update public\.cotizaciones set estado = 'convertida'/);
});

test("373: el disparador de cerca bloquea con FOR SHARE el reclamo y falla (F4813) si la identidad ya no es la vigente; reclamar y completar son SECURITY DEFINER solo para service_role", () => {
  const sql = sinComentarios(MIG373);
  assert.match(sql, /create trigger trg_cotizacion_programa_cerca before insert on public\.ventas for each row/);
  assert.match(sql, /from public\.cotizacion_programa_conversiones c where c\.contrato_uid = new\.contrato_uid for share/);
  assert.match(sql, /F4813/);
  for (const fn of ["cotizacion_programa_reclamar", "cotizacion_programa_completar"]) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\([\\s\\S]*?security definer\\s+set search_path = public, pg_temp`));
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated`));
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role`));
  }
  assert.match(sql, /revoke all on public\.cotizacion_programa_contratos_reclamados from anon, authenticated, public/);
});

test("la aplicación declara el contrato COMPLETO antes de intentar el vínculo, y traduce «revisar el contrato»", () => {
  const cuerpo = ACC.slice(ACC.indexOf("const vincularCotizacion = async () => {"));
  const iCompletar = cuerpo.indexOf('"cotizacion_programa_completar"');
  const iCerrar = cuerpo.indexOf('"cotizacion_programa_cerrar"');
  assert.ok(iCompletar > 0 && iCerrar > iCompletar, "completar antes de cerrar");
  assert.match(ACC, /F4812: "Existe un contrato de un intento anterior/);
});

// ── R14-1: la visibilidad pública se impone en el SERVIDOR para el visitante y el aliado, antes de calcular y de escribir ──
test("R14-1: calcular, guardar y cotizar servicios (visitante y aliado) exigen la regla única `programaVisibleEnPublico` ANTES de calcular; el personal interno conserva sus borradores", () => {
  // la única lectura de visibilidad: clave de servicio, falla cerrado, regla única
  const fn = ACC.slice(ACC.indexOf("async function programaVisibleParaCotizar("), ACC.indexOf("const MENSAJE_COTIZACION_NO_DISPONIBLE"));
  assert.match(fn, /\.from\("programas"\)\.select\("publicado, activo, destino_fijo_id"\)\.eq\("id", programaId\)\.maybeSingle\(\)/);
  assert.match(fn, /if \(error\) \{[^}]*return false; \}/, "falla cerrado si no se puede leer");
  assert.match(fn, /return !!prog && programaVisibleEnPublico\(prog\)/);
  // calcular/guardar: una sola puerta, antes del cálculo y de toda escritura
  const cuerpo = ACC.slice(ACC.indexOf("async function calcularCotizacionProgramaInterno("), ACC.indexOf("function vistaClienteDe("));
  const iGuarda = cuerpo.indexOf("actor.tipo !== \"interno\" && !(await programaVisibleParaCotizar(i.programaId, flujoId))");
  assert.ok(iGuarda >= 0 && cuerpo.indexOf("reservarProgramaInterno(inp") > iGuarda, "la regla va antes del cálculo");
  const guardar = ACC.slice(ACC.indexOf("export async function guardarCotizacionPrograma("), ACC.indexOf("export async function registrarInteresCotizacionPrograma"));
  assert.ok(guardar.indexOf("calcularCotizacionProgramaInterno(input, actor)") > 0 && guardar.indexOf("calcularCotizacionProgramaInterno(input, actor)") < guardar.indexOf('.from("cotizaciones")'));
  assert.match(ACC, /export async function calcularCotizacionPrograma\([\s\S]*?calcularCotizacionProgramaInterno\(input, a\.actor\)/);
  // cotizar servicios (también pública): misma regla, antes de leer o devolver nada; el interno queda exento
  const serv = ACC.slice(ACC.indexOf("export async function cotizarServiciosPrograma("), ACC.indexOf("async function reservarProgramaInterno("));
  assert.match(serv, /const actorVis = await resolverActorCotizacionPrograma\(\);\s+if \(!\(actorVis\.ok && actorVis\.actor\.tipo === "interno"\) && !\(await programaVisibleParaCotizar\(Number\(input\.programaId\), generarFlujoId\(\)\)\)\) return \{ ok: false, error: MENSAJE_PROGRAMA_NO_COTIZABLE \}/);
  assert.ok(serv.indexOf("actorVis") < serv.indexOf("createAdminClient()") && serv.indexOf("actorVis") < serv.indexOf('.from("programas")'));
  // el mensaje es único (no distingue «no existe», «no publicado» ni «sin destino»)
  assert.match(ACC, /const MENSAJE_PROGRAMA_NO_COTIZABLE = "Este programa no está disponible para cotizar\."/);
  assert.match(leer("app/tarifario/programa/[id]/page.tsx"), /programaVisibleEnPublico\(det\.programa\)/);
});
