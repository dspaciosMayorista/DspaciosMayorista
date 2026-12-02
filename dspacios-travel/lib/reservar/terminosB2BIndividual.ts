// ─────────────────────────────────────────────────────────────────────────
// Términos B2B de una cotización INDIVIDUAL del tarifario — bloqueo, empaquetado, porción o dinámico, FUERA de la
// oferta #63 (que se congela aparte con su propia huella de precio/vuelo/TRM) y FUERA del carrito asistido #102
// (que se congela aparte, línea por línea, con `compararLineasConCongeladas`).
//
// Reemplaza al candado anterior (que solo protegía la BNC): ahora protege TODO lo que decide cuánto paga el
// comprador y cuánto recibe el aliado, como UN SOLO BLOQUE — aliado, modalidad (PVP con comisión / NETO), moneda,
// PVP, BNC, porcentaje de comisión, comisión y total exigible. Si cualquiera de estos cambió desde que se cotizó
// (el % del aliado, el PVP, la BNC, lo que sea), se rechaza — nunca se numera con una mezcla de valores viejos y
// nuevos.
//
// `crearCotizacionInterna` (reservar/actions.ts) resuelve el aliado y el plan de comisión AL COTIZAR (antes solo
// se calculaba al convertir: el aliado no veía, desde la cotización, los mismos números con los que se
// convertiría) y guarda el bloque completo en `cotizaciones.payload.terminosB2B`. `reservarDesdeTarifarioInterno`
// lo compara contra el recalculado en vivo antes de numerar o escribir nada.
//
// Una cotización ANTERIOR a este candado no trae `terminosB2B`: no hay nada CONGELADO que comparar, así que NUNCA
// se asume "sin cambios" — se declara "no verificable" y se detiene, con los términos recalculados EN VIVO
// (`vivos`) para que quien convierte los vea antes de aceptar nada. Una aceptación solo vale para ESE bloque
// EXACTO (`confirmados`): el servidor lo vuelve a comparar contra lo que recalcule EN ESE MOMENTO — si algo
// cambió entre mostrar y aceptar, la aceptación ya no coincide y se vuelve a pedir, con los términos nuevos.
//
// Módulo PURO (sin I/O): se puede probar sin servidor ni base de datos.
// ─────────────────────────────────────────────────────────────────────────

export type ModoCompraB2B = "neta" | "comisionable" | null;

export type TerminosB2BIndividual = {
  aliadoId: number;
  modoCompra: ModoCompraB2B;
  moneda: string;
  pvp: number;
  impuesto: number; // BNC
  pct: number; // porcentaje de comisión del aliado
  comision: number | null;
  precioFinal: number; // total exigible (ventas.precio_venta)
};

export type TerminosB2BGuardados = TerminosB2BIndividual | null | undefined;

const EPS = 0.005; // mismo criterio de tolerancia que `compararLineasConCongeladas` (lib/cotizacion/asistidaB2B.ts)
const EPS_PCT = 0.0000001; // pct es una fracción (0.10); cualquier cambio real (10% → 20%) es muchísimo mayor que esto

export const MENSAJE_TERMINOS_CAMBIO =
  "Los términos B2B de esta cotización (aliado, modalidad, moneda, PVP, BNC, porcentaje, comisión o total exigible) cambiaron desde que se cotizó. No se creó ningún contrato: genera una cotización nueva desde el tarifario para congelar los valores vigentes.";
export const MENSAJE_TERMINOS_NO_VERIFICABLE =
  "Esta cotización es anterior al control de términos B2B: no se puede verificar que el aliado, la modalidad, la moneda, el PVP, la BNC, el porcentaje, la comisión y el total exigible sigan siendo los mismos que se mostraron al cotizar. Genera una cotización nueva desde el tarifario, o acepta expresamente los términos recalculados que se muestran a continuación.";

export type ResultadoTerminosB2B = { ok: true } | { ok: false; error: string; noVerificable?: boolean; vivos?: TerminosB2BIndividual };

/**
 * ¿Aplica el candado de términos B2B a esta venta? Solo B2B (nunca interno — sin comisión que proteger) y solo
 * FUERA de la oferta #63 (esa ya se protege con su propia huella de precio/vuelo/TRM, más estricta).
 */
export function aplicaCandadoTerminosB2B(args: { tipoAsesor: string | null | undefined; enOferta63: boolean }): boolean {
  return args.tipoAsesor !== "interno" && !args.enOferta63;
}

function numerosFinitos(t: TerminosB2BIndividual): boolean {
  return Number.isFinite(t.pvp) && Number.isFinite(t.impuesto) && Number.isFinite(t.pct) && Number.isFinite(t.precioFinal)
    && (t.comision == null || Number.isFinite(t.comision));
}

/** Igualdad EXACTA del bloque completo (con tolerancia de redondeo en los importes) — ningún campo es opcional. */
function terminosIguales(a: TerminosB2BIndividual, b: TerminosB2BIndividual): boolean {
  if (a.aliadoId !== b.aliadoId) return false;
  if ((a.modoCompra ?? null) !== (b.modoCompra ?? null)) return false;
  if (a.moneda !== b.moneda) return false;
  if (Math.abs(a.pvp - b.pvp) > EPS) return false;
  if (Math.abs(a.impuesto - b.impuesto) > EPS) return false;
  if (Math.abs(a.pct - b.pct) > EPS_PCT) return false;
  if ((a.comision == null) !== (b.comision == null)) return false;
  if (a.comision != null && b.comision != null && Math.abs(a.comision - b.comision) > EPS) return false;
  if (Math.abs(a.precioFinal - b.precioFinal) > EPS) return false;
  return true;
}

/**
 * Al convertir: compara los términos congelados al cotizar (`guardados`) contra los recalculados en vivo
 * (`vivos`).
 *   · `guardados` presente y distinto de `vivos` en CUALQUIER campo → se rechaza, SIEMPRE — una cotización
 *     CONGELADA nunca se actualiza en silencio; genera una nueva.
 *   · `guardados` ausente (cotización anterior a este candado) → "no verificable": se rechaza con el bloque
 *     `vivos` adjunto, SALVO que `confirmados` (lo que el llamador dice haber mostrado y aceptado) coincida
 *     EXACTAMENTE con ese mismo bloque recién recalculado — nunca una confirmación "en blanco"; si `confirmados`
 *     no coincide con `vivos` (nada confirmado todavía, o algo cambió entre mostrar y aceptar), se vuelve a
 *     rechazar con el bloque NUEVO.
 *   · iguales → ok.
 */
export function compararTerminosB2BIndividual(args: {
  guardados: TerminosB2BGuardados;
  vivos: TerminosB2BIndividual;
  confirmados?: TerminosB2BIndividual | null;
}): ResultadoTerminosB2B {
  if (args.guardados != null) {
    if (!numerosFinitos(args.guardados) || !numerosFinitos(args.vivos) || !terminosIguales(args.guardados, args.vivos)) {
      return { ok: false, error: MENSAJE_TERMINOS_CAMBIO };
    }
    return { ok: true };
  }
  if (!numerosFinitos(args.vivos)) return { ok: false, error: MENSAJE_TERMINOS_CAMBIO };
  if (args.confirmados != null && numerosFinitos(args.confirmados) && terminosIguales(args.confirmados, args.vivos)) return { ok: true };
  return { ok: false, error: MENSAJE_TERMINOS_NO_VERIFICABLE, noVerificable: true, vivos: args.vivos };
}
