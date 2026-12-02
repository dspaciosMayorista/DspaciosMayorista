// (ronda dic-2026, instrucción MÁS RECIENTE del dueño) — PRESENTATION ONLY. La fila «Ajuste por redondeo» (#120,
// `adultos: 1` fantasma — ver `lib/reservar/solicitudHotel.ts`) ya NO se muestra como fila aparte: su importe se
// refleja SOLO en el TOTAL de la(s) fila(s) de habitación real, incluso con varias habitaciones (repartido
// proporcional al peso de cada una — `repartoProporcionalConSigno`, residuo a la fracción más alta, admite
// importes negativos), SIN cambiar la tarifa por adulto que se muestra (`tarifaAdultoOriginal` conserva la
// tarifa real tal cual, para la columna «Tarifa Adulto»; el campo `tarifa_adulto` sí se ajusta internamente —
// solo así `adultos × tarifa_adulto` sigue siendo la fórmula de siempre para el TOTAL exacto de la fila, que
// puede llevar fracción de centavo si el ajuste no divide exacto entre varias habitaciones/adultos). Sin ninguna
// habitación real a la que atribuirlo (p. ej. solo servicios) la fila de ajuste queda tal cual. El contrato
// guardado y su total no cambian.
// (ronda dic-2026, 3ª vuelta): en el carrito AGRUPADO (varias unidades en un solo documento), el ajuste de
// CADA unidad solo se reparte entre SUS PROPIAS habitaciones — nunca las de otra unidad del mismo grupo, aunque
// comparta hotel/categoría/plan. Se vincula por `orden` (`mismaUnidadQueAjuste`, más abajo): la MISMA
// convención `hIdx*300+X`/`posOriginal*300+X` que ya usan `convertirCotizacionCarrito`/`crearCotizacionCarrito`
// para numerar las filas de cada unidad.
import { esLineaAjusteRedondeo } from "@/lib/reservar/solicitudHotel";
import { esLineaVueloManual } from "@/lib/cart/servicioManual";
import { repartoProporcionalConSigno } from "@/lib/contrato/repartoProporcionalConSigno";
import { distribuirReduccionConTope } from "@/lib/contrato/distribuirReduccionConTope";
import { efectoAjusteRedondeoNeto, type TerminosLiquidacionNeto } from "@/lib/contrato/efectoAjusteRedondeoNeto";
import type { ValorNetoItemDocumento } from "@/lib/contrato/valoresNetosDocumento";

type Fila = {
  id: number; descripcion: string; modo_precio: string; valor_total: number | null; adultos: number; ninos: number; tarifa_adulto: number; tarifa_nino: number;
  /** Orden guardado de la fila — en el carrito agrupado codifica la UNIDAD que la generó (`hIdx*300+X` /
   * `posOriginal*300+X`, la misma convención en cotizar y convertir): sirve para que el ajuste de UNA unidad
   * nunca se reparta sobre las habitaciones de OTRA. Ausente (flujo individual, una sola unidad implícita) =
   * nunca se restringe, el comportamiento de siempre. */
  orden?: number | null;
};
export type MarcaAjusteFusionado = { ajusteFusionado?: boolean; tarifaAdultoOriginal?: number };

const esFilaHabitacionReal = (f: Fila) =>
  f.modo_precio !== "total" && Number(f.adultos) > 0 &&
  !f.descripcion.startsWith("Servicio · ") && !esLineaVueloManual(f.descripcion) && !esLineaAjusteRedondeo(f.descripcion);

// (ronda dic-2026, 3ª vuelta): ¿pertenecen a la MISMA unidad del carrito? El orden codifica la unidad en
// bloques de 300 (`hIdx*300+X`) — sin ese dato en CUALQUIERA de las dos filas (flujo individual, o datos
// anteriores a esta convención), nunca se restringe: se vuelve al comportamiento de siempre (todas las
// habitaciones reales son candidatas).
const mismaUnidadQueAjuste = (f: Fila, aj: Fila): boolean => {
  if (f.orden == null || aj.orden == null) return true;
  return Math.floor(Number(f.orden) / 300) === Math.floor(Number(aj.orden) / 300);
};

/**
 * Pliega la fila de ajuste de redondeo (#120) en el TOTAL de TODAS las filas de habitación real, repartido
 * proporcional a su peso (adultos × tarifa). La tarifa por adulto que se MUESTRA no cambia (`tarifaAdultoOriginal`);
 * solo el total de la fila la incluye. Sin ninguna candidata, la fila de ajuste no se toca.
 */
export function plegarAjusteRedondeoItems<T extends Fila>(items: readonly T[]): { items: (T & MarcaAjusteFusionado)[]; plegado: boolean } {
  const ajustes = items.filter((i) => esLineaAjusteRedondeo(i.descripcion));
  if (!ajustes.length) return { items: [...items], plegado: false };
  let filas: (T & MarcaAjusteFusionado)[] = [...items];
  let plegado = false;
  for (const aj of ajustes) {
    if (!filas.includes(aj)) continue;
    const candidatas = filas.filter((f) => f !== aj && esFilaHabitacionReal(f) && mismaUnidadQueAjuste(f, aj));
    if (!candidatas.length) continue; // nada a lo que atribuirlo: la fila de ajuste queda tal cual
    const ajusteCent = Math.round(Number(aj.adultos) * Number(aj.tarifa_adulto) * 100);
    const pesos = candidatas.map((f) => Math.round(Number(f.adultos) * Number(f.tarifa_adulto) * 100));
    const partes = repartoProporcionalConSigno(ajusteCent, pesos);
    const porCandidata = new Map<T & MarcaAjusteFusionado, T & MarcaAjusteFusionado>();
    candidatas.forEach((base, i) => {
      const adultos = Number(base.adultos);
      if (adultos <= 0 || partes[i] === 0) return;
      const nuevoCent = Math.round(adultos * Number(base.tarifa_adulto) * 100) + partes[i];
      porCandidata.set(base, { ...base, tarifa_adulto: nuevoCent / adultos / 100, tarifaAdultoOriginal: Number(base.tarifa_adulto), ajusteFusionado: true });
    });
    filas = filas.filter((f) => f !== aj).map((f) => porCandidata.get(f) ?? f);
    plegado = true;
  }
  return { items: filas, plegado };
}

/**
 * Efecto NETO de CADA fila de ajuste (`aj.id` → efecto en dólares/pesos, ya trasladado al exigible, nunca el
 * monto crudo en PVP). Un solo lugar para esta cuenta, compartido por el llamador (para descontarle la SUMA al
 * objetivo "limpio" de `valoresNetosDocumento`) y por `plegarAjusteRedondeoNetoValores` (para repartirla) —
 * evita calcularla dos veces con criterios que podrían divergir.
 *
 * (ronda dic-2026, 5ª vuelta, instrucción del dueño) — con `terminosNetoAjuste`, CADA unidad conserva el
 * SIGNO y la magnitud de SU PROPIO ajuste: se liquida primero el efecto individual de cada una (su propio PVP
 * sin ajuste vs. con SU ajuste) — así dos ajustes que se cancelan en el total general (+USD 2 y −USD 2) no se
 * anulan entre sí en el documento, cada unidad conserva el suyo. Pero la SUMA de esos efectos individuales no
 * siempre coincide con el efecto de liquidar TODO el documento junto (el redondeo de la comisión reacciona al
 * PVP COMBINADO, no a la suma de PVPs liquidados por separado — ver la 4ª vuelta) — ese remanente (la
 * diferencia) se reparte en CENTAVOS entre las unidades que generaron un ajuste propio, proporcional a cuánto
 * aportó cada una al ajuste crudo total, para que la suma de los efectos finales coincida EXACTO con el
 * exigible real. Sin esos términos (venta interna/sin B2B) o si la liquidación falla, cae a la razón NETO/PVP
 * aproximada de siempre (`ratioNeto`, 2ª vuelta) — ver `efectoAjusteRedondeoNeto.ts`.
 *
 * (ronda dic-2026, 6ª-9ª vuelta, instrucción del dueño — SUPERADAS por la 10ª, historia abajo) — las rondas
 * 6ª a 9ª fueron acotando el reparto por etapas: primero restringiéndolo a las unidades cuyo AJUSTE PVP
 * ORIGINAL (nunca el efecto propio ya liquidado, que puede llegar con el signo volteado por su PROPIO
 * redondeo de comisión) compartiera el signo del remanente (6ª-7ª); luego, dentro de ese grupo, dándole a
 * cada unidad ROTA (su propio efecto con el signo volteado) un mínimo de un centavo antes de repartir el
 * sobrante (8ª-9ª). Esas reglas solo miraban el REMANENTE (la diferencia entre liquidar junto y la suma de
 * los efectos propios) como única fuente de dinero para corregir signos — y fallaban cuando el remanente era
 * CERO (o insuficiente) pero una unidad limpia con mucho sobrante (ej. propio +USD 1,50) podía prestarle a
 * una rota (propio −USD 0,99) sin que el remanente externo tuviera que aportar nada.
 *
 * (ronda dic-2026, 10ª vuelta, instrucción del dueño) — REGLA GENERAL definitiva: la posibilidad del reparto
 * se decide mirando TODOS los efectos finales y el EXIGIBLE TOTAL en centavos (`rCombinado.efecto`), no solo
 * el remanente. Punto de partida de cada unidad (su «línea base»): ROTA (su propio efecto con el signo
 * volteado) → el PISO de un centavo en su propio signo; LIMPIA (su signo ya es el correcto) → su propio
 * efecto EXACTO, sin tocar. Si la suma de esas líneas base ya coincide con el exigible total, no hay nada más
 * que hacer. Si no coincide, hay una diferencia (`leftover`) que hay que acomodar:
 *   · Si existe alguna unidad cuyo AJUSTE ORIGINAL ya tiene el MISMO signo que esa diferencia, crecer en esa
 *     dirección es SIEMPRE seguro (nunca cruza su propio cero, sin importar cuánto se le dé) — se reparte
 *     proporcional por peso entre esas unidades, igual que las rondas anteriores.
 *   · Si NINGUNA unidad comparte el signo de la diferencia (todas las que hay son del signo CONTRARIO), la
 *     única forma de llegar al exigible exacto es QUITARLE importe a esas unidades — y ahí es donde esta
 *     ronda cambia la regla: se permite tomar importe de una unidad CON AJUSTE y dárselo a otra, siempre que
 *     AMBAS conserven al menos un centavo de su propio signo original (`distribuirReduccionConTope.ts`, con
 *     tope = cuánto puede perder cada una sin cruzar su propio piso — 0 para las ya rotas-y-en-el-piso, su
 *     propio sobrante para las limpias). Si los topes combinados alcanzan para absorber toda la diferencia,
 *     se aplica (reparto proporcional por peso, saturando primero a la que menos margen tiene); si NO
 *     alcanzan ni dándole TODO el margen disponible a cada una, es el límite matemático real (ver abajo) y no
 *     se inventa una prioridad entre rotas sin que el dueño la apruebe — se cae al reparto proporcional
 *     simple de siempre (puede dejar alguna en signo contrario).
 * Las unidades SIN ajuste (`ajusteCrudoFila` 0) nunca entran a nada de esto — su efecto final es siempre 0,
 * exactamente como antes de cualquier ronda.
 *
 * (ronda dic-2026, 11ª vuelta, instrucción del dueño — corrección de la 10ª) — `distribuirReduccionConTope`
 * devuelve una reducción de MAGNITUD, pensada como si el valor fuera siempre positivo (acercarlo a cero es
 * restar). Aplicarla tal cual (`base + partes`) solo acerca a cero a una línea base POSITIVA; a una NEGATIVA
 * la aleja (sumar un negativo la hace MÁS negativa) — invirtiendo también la suma total, que dejaba de
 * coincidir con el exigible real. Se corrige aplicando la reducción con el signo de la propia línea base
 * (`signoDe(b) * partes[i]`): sobre una base positiva sigue restando (sin cambio); sobre una negativa, suma
 * (la acerca a cero). Caso real que lo expone: dos unidades de USD 102 (2 adultos cada una) con ajustes
 * −USD 2 en ambas — el remanente combinado no cabía en ninguna que «creciera» en su propia dirección (ambas
 * ya negativas, el remanente positivo), así que entraba a este reparto; sin la corrección, ambas se volvían
 * MÁS negativas de lo real (invirtiendo también Σefectos) en vez de acercarse a su valor correcto (−USD 1,50
 * cada una).
 *
 * ⚠️ Límite matemático REAL (no del algoritmo, verificado — pendiente de decisión del dueño para elegir una
 * prioridad entre rotas cuando ocurra): sigue existiendo cuando TODAS las unidades con ajuste comparten el
 * mismo signo original y el exigible total, descontando lo que cada una puede ceder como máximo (hasta su
 * propio piso de un centavo), aun así no alcanza — la suma de valores todos del mismo signo, acotados por
 * abajo en magnitud, no puede cruzar al signo contrario. Ejemplo real (pct 20 %, BNC 0, modoCompra «neta»,
 * sin recobro): unidad A PVP USD 104,00 con ajuste +USD 0,01 (propio +USD 0,01, limpia) y unidad B PVP
 * USD 48,49 con ajuste +USD 0,01 (propio +USD 0,01, limpia) — ambas YA están en su propio piso (+1 centavo),
 * sin nada que cederse entre sí. El PVP combinado (USD 152,49) cruza su propio umbral de redondeo al sumarle
 * el ajuste total (+USD 0,02): la comisión combinada sube de USD 30 a USD 31, dejando
 * `rCombinado.efecto = −USD 0,98`. Ni A ni B tienen margen que dar (ambas en su piso): los topes combinados
 * son 0 — no hay reparto posible (proporcional, por transferencia, o de cualquier otro tipo) que evite que al
 * menos una quede en signo contrario. El código de abajo cae al reparto proporcional simple entre todas y
 * ambas terminan negativas; es consecuencia de la imposibilidad, no un defecto nuevo de este reparto.
 */
export function efectosAjusteRedondeoNeto<T extends Fila>(
  items: readonly T[],
  ratioNeto: number,
  brutoSinAjusteTotal: number,
  terminosNetoAjuste?: TerminosLiquidacionNeto | null,
): Map<number, number> {
  const ajustes = items.filter((i) => esLineaAjusteRedondeo(i.descripcion));
  const porAjuste = ajustes
    .map((aj) => ({
      aj,
      candidatas: items.filter((f) => f !== aj && esFilaHabitacionReal(f) && mismaUnidadQueAjuste(f, aj)),
      ajusteCrudoFila: Number(aj.adultos) * Number(aj.tarifa_adulto),
    }))
    .filter((x) => x.candidatas.length > 0); // sin candidata: la fila de ajuste conserva su propio total NETO (sigue mostrándose como fila)
  const mapa = new Map<number, number>();
  if (!porAjuste.length) return mapa;

  if (terminosNetoAjuste) {
    const efectosPropios = porAjuste.map((x) => {
      const pvpUnidadSinAjuste = x.candidatas.reduce((s, f) => s + Number(f.adultos) * Number(f.tarifa_adulto), 0);
      return efectoAjusteRedondeoNeto(pvpUnidadSinAjuste, x.ajusteCrudoFila, terminosNetoAjuste);
    });
    const ajusteCrudoTotal = porAjuste.reduce((s, x) => s + x.ajusteCrudoFila, 0);
    const rCombinado = efectoAjusteRedondeoNeto(brutoSinAjusteTotal, ajusteCrudoTotal, terminosNetoAjuste);
    if (rCombinado.ok && efectosPropios.every((r) => r.ok)) {
      const signoDe = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
      const propios = efectosPropios.map((r) => (r.ok ? r.efecto : 0));
      const propiosCent = propios.map((p) => Math.round(p * 100));
      const crudoCent = porAjuste.map((x) => Math.round(x.ajusteCrudoFila * 100));
      const pesos = crudoCent.map((c) => Math.abs(c));
      const tCent = Math.round(rCombinado.efecto * 100);

      // Línea base por unidad (10ª vuelta): ROTA (su propio efecto con el signo volteado respecto a SU propio
      // ajuste original) → el PISO de un centavo en su propio signo; LIMPIA (ya correcto) → su propio efecto
      // EXACTO, sin tocar; SIN AJUSTE (`ajusteCrudoFila` 0) → siempre 0, nunca entra a nada de esto.
      const base = propiosCent.map((p, i) => (crudoCent[i] === 0 ? 0 : signoDe(p) !== signoDe(crudoCent[i]) ? signoDe(crudoCent[i]) : p));
      const sumaBase = base.reduce((s, b) => s + b, 0);
      const leftover = tCent - sumaBase;

      let finalesCent: number[];
      if (leftover === 0) {
        finalesCent = base;
      } else {
        const signoLeftover = signoDe(leftover);
        // Crecer en la dirección del leftover es SIEMPRE seguro para una unidad cuyo ajuste ORIGINAL ya tiene
        // ese mismo signo (sumarle magnitud en su propia dirección jamás cruza su propio cero).
        const pesosCrecen = crudoCent.map((c, i) => (signoDe(c) === signoLeftover ? pesos[i] : 0));
        if (pesosCrecen.some((p) => p > 0)) {
          const partes = repartoProporcionalConSigno(leftover, pesosCrecen);
          finalesCent = base.map((b, i) => b + partes[i]);
        } else {
          // Nadie puede crecer sin riesgo en esa dirección: la única forma de llegar al exigible exacto es
          // QUITARLE importe a las unidades del signo CONTRARIO (que son, por eliminación, todas las que hay)
          // — permitido siempre que cada una conserve al menos un centavo de SU PROPIO signo original. Tope
          // por unidad: 0 para las ya rotas-y-en-su-piso (sin margen), su propio sobrante para las limpias.
          const pesosReducen = crudoCent.map((c, i) => (signoDe(c) === -signoLeftover ? pesos[i] : 0));
          const topes = base.map((b) => Math.max(Math.abs(b) - 1, 0));
          const { partes, restante } = distribuirReduccionConTope(Math.abs(leftover), pesosReducen, topes);
          if (restante === 0) {
            // `partes` es una reducción de MAGNITUD (siempre ≤ 0, pensada como si el valor fuera positivo):
            // acercar una unidad POSITIVA a cero es restar, pero acercar una NEGATIVA a cero es SUMAR — por
            // eso se aplica con el signo de la propia línea base (`signoDe(b)`), nunca sumada tal cual.
            finalesCent = base.map((b, i) => b + signoDe(b) * partes[i]);
          } else {
            // Límite matemático REAL: ni dándole a cada una TODO el margen disponible alcanza para llegar al
            // exigible exacto sin cruzar a alguna — sin una prioridad aprobada por el dueño sobre cuál se
            // arregla primero, se cae al reparto proporcional simple de siempre (puede dejar alguna en signo
            // contrario; ver el límite matemático documentado arriba).
            const partesFallback = repartoProporcionalConSigno(leftover, pesos);
            finalesCent = base.map((b, i) => b + partesFallback[i]);
          }
        }
      }
      porAjuste.forEach((x, i) => mapa.set(x.aj.id, finalesCent[i] / 100));
      return mapa;
    }
    // La liquidación exacta falló (términos inválidos): cae a la razón aproximada de siempre, abajo.
  }
  for (const { aj, ajusteCrudoFila } of porAjuste) mapa.set(aj.id, ajusteCrudoFila * ratioNeto);
  return mapa;
}

/**
 * Hermana NETO de `plegarAjusteRedondeoItems`: la tarifa por adulto en NETO (`valoresDoc.get(id).adultoTotal`)
 * debe calcularse ANTES del ajuste de redondeo (instrucción MÁS RECIENTE del dueño) — nunca con el peso del
 * ajuste mezclado en la ponderación. Por eso el llamador EXCLUYE la fila de ajuste de `valoresNetosDocumento`.
 *
 * `efectosPorAjusteId` ya trae el efecto NETO de cada fila de ajuste (`efectosAjusteRedondeoNeto`, arriba) —
 * esta función solo lo REPARTE en centavos entre las habitaciones reales candidatas de SU MISMA unidad
 * (`mismaUnidadQueAjuste`), admite cualquier signo, al TOTAL de la fila, nunca a su tarifa por adulto. Mismo
 * criterio de ponderación (peso PVP: adultos × tarifa_adulto) y mismo reparto con signo que la versión PVP.
 */
export function plegarAjusteRedondeoNetoValores<T extends Fila>(
  items: readonly T[],
  valores: ReadonlyMap<number, ValorNetoItemDocumento>,
  efectosPorAjusteId: ReadonlyMap<number, number>,
): Map<number, ValorNetoItemDocumento> {
  const ajustes = items.filter((i) => esLineaAjusteRedondeo(i.descripcion));
  if (!ajustes.length) return new Map(valores);
  let mapa = new Map(valores);
  for (const aj of ajustes) {
    const efecto = efectosPorAjusteId.get(aj.id);
    if (efecto == null) continue;
    const candidatas = items.filter((f) => f !== aj && esFilaHabitacionReal(f) && mismaUnidadQueAjuste(f, aj));
    if (!candidatas.length) continue; // sin candidata: la fila de ajuste conserva su propio total NETO (sigue mostrándose como fila)
    const ajusteCentNeto = Math.round(efecto * 100);
    const pesos = candidatas.map((f) => Math.round(Number(f.adultos) * Number(f.tarifa_adulto) * 100));
    const partes = repartoProporcionalConSigno(ajusteCentNeto, pesos);
    const nuevo = new Map(mapa);
    candidatas.forEach((f, i) => {
      if (partes[i] === 0) return;
      const actual = nuevo.get(f.id);
      if (!actual) return;
      nuevo.set(f.id, { ...actual, total: actual.total + partes[i] / 100 });
    });
    mapa = nuevo;
  }
  return mapa;
}
