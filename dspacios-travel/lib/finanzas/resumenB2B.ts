// Resumen B2B (Dashboard → Ventas, botón "Resumen B2B") — reglas PURAS, sin
// base de datos: todo se prueba en pruebas/resumenB2B.test.ts.
//
// Facturación y Comisión son DOS pipelines independientes sobre los mismos
// datos crudos, cada uno con su propia unidad de atribución:
//   · Facturación: UNA fila por contrato, atribuida al aliado de
//     `ventas.aliado_id` (el vínculo fuerte al catálogo desde la migración
//     143). Monto = "total exigible" (`ventas.precio_venta`, que en NETO ya
//     es PVP − comisión — ver lib/finanzas/netoB2B.ts), por `fecha_venta`.
//   · Comisión: en PVP, CADA fila `aliados_b2b` registrada se atribuye a SU
//     PROPIO `aliado_id` (dos beneficiarios de un mismo contrato quedan en
//     dos atribuciones separadas, cada una bajo su aliado — cae al aliado de
//     la venta solo si la fila no trae el suyo, dato legado). En NETO
//     (`ventas.comision_estado = 'descontada'`) se atribuye `comision_b2b`
//     UNA SOLA VEZ al aliado de la venta — nunca se vuelve a sumar ninguna
//     fila `aliados_b2b` de ese contrato (evita contar dos veces una
//     comisión ya descontada del precio — #38,
//     `esComisionEnContratoNeto`). Ambos casos usan la comisión generada
//     ANTES de retención (`calcComisionB2B().totalComision`, no
//     `totalPagar`) como criterio común: es el único número que PVP y NETO
//     comparten de verdad — `totalPagar` ya trae una retención que NETO
//     nunca modela a este nivel.
//
// Las dos pipelines excluyen contratos anulados/cancelados y solo atribuyen
// a un aliado presente en el catálogo cargado; el tenant y el filtro de
// permisos (mismos roles que /dashboard/comisiones) se aplican ANTES, en la
// consulta del servidor (ver resumenB2BActions.ts).
import { calcularComisionFila, normalizarNombreAliado, type FilaComisionB2B } from "@/lib/finanzas/comisionB2B";

// Mismo mapeo que lib/crm/clientesContratos68.ts::claseEstado (anulado/anulada
// y cancelado/cancelada son el mismo estado terminal "cancelado" en todo el
// sistema) — repetido aquí literal, sin importar ese módulo de CRM, para que
// este archivo quede sin dependencias fuera de comisionB2B.ts.
const ESTADOS_EXCLUIDOS = new Set(["cancelado", "cancelada", "anulado", "anulada"]);
export function esContratoAnuladoOCancelado(estado: string | null | undefined): boolean {
  return ESTADOS_EXCLUIDOS.has((estado ?? "").trim().toLowerCase());
}

export type TipoAliado = "agencia" | "freelance";
export type Moneda = "COP" | "USD";
export type Modalidad = "pvp" | "neto";

function tipoDeAliado(tipo: string | null | undefined): TipoAliado | null {
  return tipo === "freelance" ? "freelance" : tipo === "agencia" ? "agencia" : null;
}
function monedaDe(m: string | null | undefined): Moneda {
  return m === "USD" ? "USD" : "COP";
}

/** Lectura cruda de `ventas` (columnas necesarias, ya filtradas por tenant + aliado_id no nulo en el servidor). */
export type VentaB2BRaw = {
  numero_contrato: string;
  aliado_id: number | null;
  moneda: string | null;
  precio_venta: number | null;
  estado: string | null;
  fecha_venta: string | null;
  /** 'descontada' = contrato NETO (la comisión ya se restó del precio). */
  comision_estado: string | null;
  comision_b2b: number | null;
};

/** Catálogo `aliados` (global, sin tenant — igual que `asesores`). */
export type AliadoCatalogoRaw = { id: number; nombre: string; tipo: string | null };

// ── Facturación: una fila por contrato ────────────────────────────────────
export type FacturacionContrato = {
  numeroContrato: string;
  aliadoId: number;
  aliadoNombre: string;
  aliadoTipo: TipoAliado | null;
  moneda: Moneda;
  fechaVenta: string | null;
  modalidad: Modalidad;
  /** "Total exigible" del contrato (ventas.precio_venta): en NETO ya es PVP − comisión. */
  totalExigible: number;
};

/**
 * Una fila por contrato elegible, atribuida al aliado de `ventas.aliado_id`.
 * Descarta contratos sin `aliado_id`, anulados/cancelados, o cuyo aliado no
 * está en el catálogo cargado.
 */
export function construirFacturacionB2B(ventas: VentaB2BRaw[], catalogoAliados: Map<number, AliadoCatalogoRaw>): FacturacionContrato[] {
  const out: FacturacionContrato[] = [];
  for (const v of ventas) {
    if (v.aliado_id == null) continue;
    if (esContratoAnuladoOCancelado(v.estado)) continue;
    const aliado = catalogoAliados.get(v.aliado_id);
    if (!aliado) continue;
    out.push({
      numeroContrato: v.numero_contrato,
      aliadoId: v.aliado_id,
      aliadoNombre: aliado.nombre,
      aliadoTipo: tipoDeAliado(aliado.tipo),
      moneda: monedaDe(v.moneda),
      fechaVenta: v.fecha_venta,
      modalidad: v.comision_estado === "descontada" ? "neto" : "pvp",
      totalExigible: Math.max(0, Number(v.precio_venta) || 0),
    });
  }
  return out;
}

// ── Comisión: una atribución por beneficiario ─────────────────────────────
export type AtribucionComision = {
  numeroContrato: string;
  aliadoId: number;
  aliadoNombre: string;
  aliadoTipo: TipoAliado | null;
  moneda: Moneda;
  fechaVenta: string | null;
  modalidad: Modalidad;
  /** Comisión generada ANTES de retención (criterio común con NETO, ver cabecera del archivo). */
  comision: number;
};

/**
 * Comisión B2B atribuida por beneficiario. NETO: una atribución por contrato,
 * atribuida al aliado de LA VENTA (`ventas.aliado_id`) — si la venta no
 * tiene aliado en la cabecera no hay a quién atribuirla, nunca se adivina.
 * PVP: una atribución por CADA fila `aliados_b2b` registrada, al
 * `aliado_id` de esa fila (o al de la venta si la fila no tiene el suyo —
 * dato legado); a diferencia de NETO, un contrato PVP SÍ puede atribuirse
 * aunque `ventas.aliado_id` sea nulo, siempre que la fila de comisión traiga
 * su propio `aliado_id` válido (contrato asistido/legado sin vínculo en
 * `ventas`, pero la comisión se registró a mano eligiendo el aliado del
 * catálogo). Un contrato PVP sin ninguna fila registrada todavía ("por
 * definir") no produce ninguna atribución — la comisión no se inventa.
 */
export function construirComisionB2B(
  ventas: VentaB2BRaw[],
  aliadosB2BPorContrato: Map<string, FilaComisionB2B[]>,
  catalogoAliados: Map<number, AliadoCatalogoRaw>,
): AtribucionComision[] {
  const out: AtribucionComision[] = [];
  for (const v of ventas) {
    if (esContratoAnuladoOCancelado(v.estado)) continue;
    const moneda = monedaDe(v.moneda);
    if (v.comision_estado === "descontada") {
      if (v.aliado_id == null) continue;
      const aliado = catalogoAliados.get(v.aliado_id);
      if (!aliado) continue;
      out.push({
        numeroContrato: v.numero_contrato, aliadoId: v.aliado_id, aliadoNombre: aliado.nombre,
        aliadoTipo: tipoDeAliado(aliado.tipo), moneda, fechaVenta: v.fecha_venta, modalidad: "neto",
        comision: Math.max(0, Number(v.comision_b2b) || 0),
      });
      continue;
    }
    const filas = aliadosB2BPorContrato.get(v.numero_contrato) ?? [];
    for (const f of filas) {
      const idAtribuido = f.aliado_id ?? v.aliado_id;
      if (idAtribuido == null) continue;
      const aliado = catalogoAliados.get(idAtribuido);
      if (!aliado) continue;
      out.push({
        numeroContrato: v.numero_contrato, aliadoId: idAtribuido, aliadoNombre: aliado.nombre,
        aliadoTipo: tipoDeAliado(aliado.tipo), moneda, fechaVenta: v.fecha_venta, modalidad: "pvp",
        comision: calcularComisionFila(f).totalComision,
      });
    }
  }
  return out;
}

// ── Filtros compartidos (mes/año, tipo de aliado, moneda, PVP/NETO, nombre) ─
export type FiltrosResumenB2B = {
  anio?: number | null;
  /** 1–12; se ignora si `anio` no viene con él (igual que el resto del filtro: ambos sobre `fecha_venta`). */
  mes?: number | null;
  tipoAliado?: TipoAliado | null;
  moneda: Moneda;
  /** null/undefined = todas las modalidades. */
  modalidad?: Modalidad | null;
  /** Nombre del aliado; comparación sin tildes/mayúsculas (normalizarNombreAliado). */
  busqueda?: string | null;
};

type FilaFiltrable = { aliadoNombre: string; aliadoTipo: TipoAliado | null; moneda: Moneda; fechaVenta: string | null; modalidad: Modalidad };

/** Mismos filtros, aplicables a Facturación (FacturacionContrato) y a Comisión (AtribucionComision) por igual. */
export function aplicarFiltrosComunes<T extends FilaFiltrable>(filas: T[], f: FiltrosResumenB2B): T[] {
  const needle = normalizarNombreAliado(f.busqueda ?? "");
  return filas.filter((r) => {
    if (r.moneda !== f.moneda) return false;
    if (f.tipoAliado && r.aliadoTipo !== f.tipoAliado) return false;
    if (f.modalidad && r.modalidad !== f.modalidad) return false;
    if (f.anio != null) {
      const y = r.fechaVenta ? Number(r.fechaVenta.slice(0, 4)) : NaN;
      if (y !== f.anio) return false;
    }
    if (f.mes != null) {
      const m = r.fechaVenta ? Number(r.fechaVenta.slice(5, 7)) : NaN;
      if (m !== f.mes) return false;
    }
    if (needle) {
      const hay = normalizarNombreAliado(r.aliadoNombre);
      if (!hay || !hay.includes(needle)) return false;
    }
    return true;
  });
}

// ── Agrupación por aliado ──────────────────────────────────────────────────
export type FacturacionAliadoRow = {
  aliadoId: number;
  aliadoNombre: string;
  aliadoTipo: TipoAliado | null;
  moneda: Moneda;
  contratos: number;
  total: number;
};

/** Ranking de Facturación: cantidad de contratos + total exigible del periodo, por aliado. */
export function agruparFacturacionB2B(filas: FacturacionContrato[]): FacturacionAliadoRow[] {
  const map = new Map<number, FacturacionAliadoRow>();
  for (const f of filas) {
    const cur = map.get(f.aliadoId) ?? { aliadoId: f.aliadoId, aliadoNombre: f.aliadoNombre, aliadoTipo: f.aliadoTipo, moneda: f.moneda, contratos: 0, total: 0 };
    cur.contratos += 1;
    cur.total += f.totalExigible;
    map.set(f.aliadoId, cur);
  }
  return [...map.values()];
}

export type ComisionAliadoRow = {
  aliadoId: number;
  aliadoNombre: string;
  aliadoTipo: TipoAliado | null;
  moneda: Moneda;
  /** Contratos DISTINTOS que le atribuyeron comisión a este aliado (un contrato con 2 filas para el mismo aliado cuenta 1 vez). */
  contratos: number;
  /** PVP registrada + NETO descontada (una sola vez por contrato), antes de retención. */
  totalComision: number;
  /** Cuánto de `totalComision` viene de contratos PVP (filas `aliados_b2b`). */
  comisionPvp: number;
  /** Cuánto de `totalComision` viene de contratos NETO (`ventas.comision_b2b`). */
  comisionNeto: number;
};

/** Ranking de Comisión: comisión generada por aliado (atribuida por beneficiario), con el desglose PVP/NETO. */
export function agruparComisionB2B(atribuciones: AtribucionComision[]): ComisionAliadoRow[] {
  const map = new Map<number, ComisionAliadoRow & { _contratos: Set<string> }>();
  for (const a of atribuciones) {
    const cur = map.get(a.aliadoId) ?? {
      aliadoId: a.aliadoId, aliadoNombre: a.aliadoNombre, aliadoTipo: a.aliadoTipo, moneda: a.moneda,
      contratos: 0, totalComision: 0, comisionPvp: 0, comisionNeto: 0, _contratos: new Set<string>(),
    };
    cur._contratos.add(a.numeroContrato);
    cur.totalComision += a.comision;
    if (a.modalidad === "pvp") cur.comisionPvp += a.comision;
    else cur.comisionNeto += a.comision;
    map.set(a.aliadoId, cur);
  }
  return [...map.values()].map(({ _contratos, ...resto }) => ({ ...resto, contratos: _contratos.size }));
}

export type OrdenRanking = "importe_desc" | "importe_asc" | "nombre_asc" | "nombre_desc";

/** Orden de cada ranking: mayor a menor / menor a mayor (importe) o A–Z / Z–A (nombre). Independiente por pestaña. */
export function ordenarRanking<T>(filas: T[], orden: OrdenRanking, importeDe: (f: T) => number, nombreDe: (f: T) => string): T[] {
  const copia = [...filas];
  switch (orden) {
    case "importe_desc": copia.sort((a, b) => importeDe(b) - importeDe(a)); break;
    case "importe_asc": copia.sort((a, b) => importeDe(a) - importeDe(b)); break;
    case "nombre_asc": copia.sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), "es")); break;
    case "nombre_desc": copia.sort((a, b) => nombreDe(b).localeCompare(nombreDe(a), "es")); break;
  }
  return copia;
}

export type Pagina<T> = { filas: T[]; pagina: number; totalPaginas: number; total: number };

/** 10 por página (fijo, pedido del dueño). `pagina` 1-based; se acota a [1, totalPaginas]. */
export function paginar<T>(filas: T[], pagina: number, porPagina = 10): Pagina<T> {
  const total = filas.length;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const p = Math.min(Math.max(1, Math.trunc(pagina) || 1), totalPaginas);
  const inicio = (p - 1) * porPagina;
  return { filas: filas.slice(inicio, inicio + porPagina), pagina: p, totalPaginas, total };
}

/** Años/meses presentes en las filas (para poblar los `<select>` del filtro), más recientes primero. */
export function aniosDisponibles(filas: { fechaVenta: string | null }[]): number[] {
  const set = new Set<number>();
  for (const f of filas) {
    if (!f.fechaVenta) continue;
    const y = Number(f.fechaVenta.slice(0, 4));
    if (Number.isFinite(y)) set.add(y);
  }
  return [...set].sort((a, b) => b - a);
}
