// Caché + dedup, en memoria del navegador, para el detalle bajo demanda del
// tarifario (Tier 2 de la carga en dos niveles — ver app/tarifario/
// detalle-actions.ts). Vive a nivel de MÓDULO (no de componente): sobrevive
// mientras la pestaña siga abierta y se reinicia solo con una recarga
// completa de página — exactamente "durante esa visita", ni más ni menos.
//
// Dos garantías, ambas pedidas explícitamente:
//   · "Impedir solicitudes duplicadas mientras una misma combinación está
//     cargando" — si el usuario abre el mismo hotel dos veces seguidas (o
//     dos pestañas del tarifario piden el mismo detalle casi a la vez), la
//     SEGUNDA llamada reutiliza la promesa en vuelo de la primera en vez de
//     disparar una consulta nueva.
//   · "Poder reutilizar en memoria un detalle ya solicitado" — un detalle
//     que ya resolvió con éxito se sirve instantáneo la próxima vez, sin
//     volver a pedirlo al servidor.
//
// Un resultado con ERROR (`ok:false`) o una promesa que se RECHAZA nunca se
// cachea — un fallo transitorio no debe "pegarse" para el resto de la
// visita; cerrar y volver a abrir el mismo hotel reintenta la consulta.
import { claveComboAlcanceNormalizada, type ComboIdentidad } from "./comboKey.ts";

export type EstadoDetalle<T> =
  | { estado: "cargando" }
  | { estado: "ok"; filas: T[] }
  | { estado: "error"; mensaje: string };

type ResultadoAccion<T> = { ok: true; filas: T[] } | { ok: false; error: string };

const enVuelo = new Map<string, Promise<ResultadoAccion<unknown>>>();

/**
 * Clave de caché para "Ver opciones" de un hotel — incluye el ALCANCE DE
 * COMBOS activo (búsqueda/categoría/régimen/origen/destino/salida, ver
 * lib/tarifario/comboKey.ts), normalizado (orden estable, deduplicado), para
 * que cambiar CUALQUIER filtro NUNCA reutilice el detalle cacheado de un
 * alcance distinto (ronda 6, ítem 2 — generaliza la revisión anterior, que
 * solo incorporaba `bloqueoIds` y solo para el submódulo Bloqueo). Pura y
 * testeable con ejecución real.
 */
export function claveDetalleHotel(modulo: "bloqueo" | "porcion_terrestre", hotelId: number, combos: ComboIdentidad[]): string {
  return `hotel:${modulo}:${hotelId}:${claveComboAlcanceNormalizada(combos)}`;
}

/**
 * Clave de caché para Vista tabla → pestaña Salidas (bloqueo/dinámico) — un
 * id estructural (`bloqueoId`/`salidaId`) identifica QUÉ salida se abrió,
 * pero el alcance de `combos` (búsqueda/categoría/régimen activos) también
 * debe formar parte de la clave: la ronda anterior no incorporaba NINGÚN
 * filtro a esta clave (`salida:bloqueo:${id}` a secas), así que cambiar de
 * filtro y volver a abrir la MISMA salida servía el detalle SIN filtrar
 * desde caché.
 */
export function claveDetalleSalida(modulo: "bloqueo" | "dinamico", id: number, combos: ComboIdentidad[]): string {
  return `salida:${modulo}:${id}:${claveComboAlcanceNormalizada(combos)}`;
}

/** Clave de caché de una salida-empaquetado SIN bloqueo_id: se identifica por su empaquetado_id (dos empaquetados con las mismas fechas no comparten caché). */
export function claveDetalleEmpaquetado(empaquetadoId: number, combos: ComboIdentidad[]): string {
  return `salida:empaquetado:${empaquetadoId}:${claveComboAlcanceNormalizada(combos)}`;
}

/** Clave de caché para Vista tabla → pestaña Porción terrestre — mismo criterio que `claveDetalleSalida`. */
export function claveDetallePaquete(paqueteId: number, combos: ComboIdentidad[]): string {
  return `paquete:${paqueteId}:${claveComboAlcanceNormalizada(combos)}`;
}

export function conCacheDetalle<T>(clave: string, cargar: () => Promise<ResultadoAccion<T>>): Promise<ResultadoAccion<T>> {
  const existente = enVuelo.get(clave);
  if (existente) return existente as Promise<ResultadoAccion<T>>;
  const p = cargar()
    .then((r) => {
      if (!r.ok) enVuelo.delete(clave);
      return r as ResultadoAccion<unknown>;
    })
    .catch((e) => {
      enVuelo.delete(clave);
      throw e;
    });
  enVuelo.set(clave, p);
  return p as Promise<ResultadoAccion<T>>;
}

// ── Carga diferida por pestaña (primera pantalla /tarifario B2C) ──────────
// Misma garantía de dedup de `conCacheDetalle` (una solicitud en vuelo no se
// duplica), pero con TRES diferencias deliberadas, pedidas explícitamente:
//   1. Forma de resultado distinta (`{ok,valor}` en vez de `{ok,filas}`):
//      las cargas diferidas por módulo/pestaña (Paquetes, Porción terrestre,
//      Receptivos, Programas, Dinámicos — ver
//      app/tarifario/cargaDiferidaActions.ts) no son listas de filas, son un
//      objeto compuesto (DatosResumenTarifario, ProgramaResumen[],
//      DinamicoPublico[]...).
//   2. Mapa PROPIO (`enVueloValor`, nunca el `enVuelo` de arriba): cada
//      entrada carga metadata de vigencia (`expiraEn`) que el Tier 2 no
//      necesita — separarlos evita mezclar dos formas de caché en la misma
//      estructura.
//   3. "Reutiliza cargas... MIENTRAS siga verificada su vigencia": un
//      resultado "ok" deja de servirse desde caché al llegar a `expiraEn` —
//      el MENOR plazo entre `TTL_MS` y `vigenteHasta` (tercera ronda: "el
//      vencimiento efectivo de las vigencias verificadas", nunca solo el TTL
//      plano — ver `conCacheValor`). La siguiente solicitud (reabrir la
//      pestaña, recuperar el foco de la ventana, o el re-chequeo que
//      programa `useCargaDiferida` en TarifarioPublic.tsx SOLO mientras esa
//      pestaña sigue siendo la que el visitante está mirando) dispara una
//      llamada REAL nueva, que vuelve a correr toda la verificación de
//      vigencia del servidor (`cargarResumenTarifario`/`aplicarFiltrosPostCarga`
//      ya hacen esto siempre, fresco, en cada invocación — lo único que
//      antes lo impedía era un caché infinito-por-visita). Un error NUNCA se
//      cachea, igual que Tier 2. `expiracionDeModuloDiferido()` expone el
//      instante vigente de una entrada para que el llamador decida CUÁNDO
//      ocultar el valor/revisar — nunca dispara nada por sí sola.
export type ResultadoValor<T> = {
  ok: true; valor: T;
  /**
   * "Vencimiento efectivo" (tercera ronda): instante (ms epoch) en el que el
   * SERVIDOR ya sabe, con certeza, que alguna vigencia verificada detrás de
   * este valor dejará de cubrir "hoy" — ver lib/tarifario/filtrosPostCarga.ts
   * (`vigenteHasta`). `undefined`/`null` = sin tope conocido por esta vía
   * (ej. Programas/Dinámicos, que no pasan por `tarifario_resumen`) — la
   * reutilización queda acotada solo por el TTL plano.
   */
  vigenteHasta?: number | null;
} | { ok: false; error: string };

type EntradaValor<T> = { promesa: Promise<ResultadoValor<T>>; expiraEn: number };
const enVueloValor = new Map<string, EntradaValor<unknown>>();

// 2 min — mismo criterio que `export const revalidate = 120` ya documentado
// en app/tarifario/page.tsx. Sobreescribible SOLO en pruebas
// (`__establecerTtlParaPruebas`), para poder simular "una vigencia que
// vence con la pestaña abierta" sin depender de un reloj real de 2 minutos.
const TTL_MS_DEFECTO = 120_000;
let _ttlMsPrueba: number | null = null;

export function conCacheValor<T>(clave: string, cargar: () => Promise<ResultadoValor<T>>): Promise<ResultadoValor<T>> {
  const ttlMs = _ttlMsPrueba ?? TTL_MS_DEFECTO;
  const existente = enVueloValor.get(clave) as EntradaValor<T> | undefined;
  // Una promesa en vuelo SIEMPRE se reutiliza (dedup), sin importar el TTL —
  // el TTL decide si se vuelve a PEDIR, nunca si una solicitud YA en curso
  // se duplica. Una promesa ya RESUELTA solo se reutiliza si sigue dentro de
  // su ventana de vigencia (`Date.now() < expiraEn`); pasada esa ventana se
  // trata como una entrada vencida — "retírala hasta comprobarla de nuevo":
  // se pide una fresca, que vuelve a verificar del lado del servidor.
  if (existente && Date.now() < existente.expiraEn) return existente.promesa;
  // Entrada propia (no un objeto literal aparte): la promesa la referencia
  // por CIERRE, así el `.then()` de abajo puede corregir `expiraEn` sobre
  // ESTA MISMA entrada sin volver a buscarla por clave (y sin arriesgar
  // corregir una entrada MÁS NUEVA si, por lo que fuera, ya se reemplazó).
  const entrada = { expiraEn: Date.now() + ttlMs } as EntradaValor<unknown>;
  entrada.promesa = cargar()
    .then((r) => {
      if (enVueloValor.get(clave) !== entrada) return r as ResultadoValor<unknown>; // una entrada más nueva ya la reemplazó
      if (!r.ok) { enVueloValor.delete(clave); return r as ResultadoValor<unknown>; }
      // "Para los precios publicados, limita la reutilización al MENOR
      // plazo entre el TTL y el vencimiento efectivo de las vigencias
      // verificadas": nunca se extiende la ventana más allá de lo que el
      // servidor YA sabe que dejará de ser vigente, aunque el TTL plano
      // todavía tuviera margen.
      entrada.expiraEn = r.vigenteHasta != null ? Math.min(Date.now() + ttlMs, r.vigenteHasta) : Date.now() + ttlMs;
      return r as ResultadoValor<unknown>;
    })
    .catch((e) => {
      if (enVueloValor.get(clave) === entrada) enVueloValor.delete(clave);
      throw e;
    });
  enVueloValor.set(clave, entrada);
  return entrada.promesa as Promise<ResultadoValor<T>>;
}

/**
 * Instante (ms epoch) en que la entrada cacheada de `clave` deja de poder
 * reutilizarse — `null` si no hay entrada (nunca se pidió, o ya se
 * descartó). SOLO LECTURA: nunca dispara ni cancela nada por sí misma — el
 * llamador (`useCargaDiferida`, TarifarioPublic.tsx) decide qué hacer con el
 * dato ("ocultar el precio al llegar a este instante", "revisar al volver a
 * la pestaña/recuperar el foco").
 */
export function expiracionDeModuloDiferido(clave: string): number | null {
  return enVueloValor.get(clave)?.expiraEn ?? null;
}

/** Clave de caché de un módulo diferido del resumen. "paquetes" agrupa los módulos `bloqueo`+`dinamico` (ver cargaDiferidaActions.ts). */
export function claveModuloDiferido(modulo: "paquetes" | "porcion_terrestre" | "servicios"): string {
  return `modulo-diferido:${modulo}`;
}

/** Clave de caché de los Programas (pestaña de nivel superior, carga diferida). */
export function claveProgramasDiferido(): string {
  return "programas-diferido";
}

/** Clave de caché de los paquetes Dinámicos (pestaña independiente de nivel superior, carga diferida). */
export function claveDinamicosDiferido(): string {
  return "dinamicos-diferido";
}

/**
 * SOLO PRUEBAS. Fuerza el TTL de `conCacheValor` (producción: 2 min) a un
 * valor controlable, para poder demostrar "una vigencia que vence con la
 * pestaña abierta" sin esperar un reloj real. `null` restaura el
 * comportamiento de producción. Nunca se llama desde código de producción.
 */
export function __establecerTtlParaPruebas(ms: number | null): void {
  _ttlMsPrueba = ms;
}

/**
 * SOLO PRUEBAS. Las claves de `conCacheDetalle` (combo-dependientes) nunca
 * colisionan entre pruebas; las de `conCacheValor` para la carga diferida
 * por pestaña (`claveModuloDiferido`/`claveProgramasDiferido`/
 * `claveDinamicosDiferido`) son FIJAS (sin parámetros) — correcto en
 * producción (una sola visita = un solo caché), pero sin esto un segundo
 * montaje de TarifarioPublic en la MISMA ejecución de `node --test`
 * reutilizaría el resultado cacheado del montaje anterior. Nunca se llama
 * desde código de producción.
 */
export function __resetCacheParaPruebas(): void {
  enVuelo.clear();
  enVueloValor.clear();
  _ttlMsPrueba = null;
}
