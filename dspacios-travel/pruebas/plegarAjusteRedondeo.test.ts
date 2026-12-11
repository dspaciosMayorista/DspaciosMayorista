import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { plegarAjusteRedondeoItems, efectosAjusteRedondeoNeto, plegarAjusteRedondeoNetoValores } from "@/lib/contrato/plegarAjusteRedondeo";
import { repartoProporcionalConSigno } from "@/lib/contrato/repartoProporcionalConSigno";
import { efectoAjusteRedondeoNeto } from "@/lib/contrato/efectoAjusteRedondeoNeto";
import { valoresNetosDocumento } from "@/lib/contrato/valoresNetosDocumento";
import { DESCRIPCION_AJUSTE_REDONDEO } from "@/lib/reservar/solicitudHotel";

// #120: la fila de ajuste de redondeo (adultos:1 fantasma) se pliega SIEMPRE en las filas de habitación real —
// incluso con varias habitaciones, repartido proporcional a su peso — nunca solo si hay una única candidata.

const fila = (over: Record<string, unknown> = {}) => ({
  id: 1, descripcion: "x", modo_precio: "por_persona", valor_total: null, adultos: 0, ninos: 0, tarifa_adulto: 0, tarifa_nino: 0, ...over,
});
const ajuste = (total: number, id = 202) => fila({ id, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: total });

describe("plegarAjusteRedondeoItems", () => {
  test("ajuste positivo que divide exacto entre los adultos de UNA habitación: se pliega, Σfilas = Σoriginal", () => {
    const hab = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 400_000 });
    const aj = ajuste(2000); // 1000 por adulto, exacto
    const { items, plegado } = plegarAjusteRedondeoItems([hab, aj]);
    assert.equal(plegado, true);
    assert.equal(items.length, 1);
    assert.equal(items[0].tarifa_adulto, 401_000);
    assert.equal(items[0].ajusteFusionado, true);
    assert.equal(items[0].tarifaAdultoOriginal, 400_000, "la tarifa que se MUESTRA (original) no cambia; solo el total de la fila la incluye");
    assert.equal(items[0].adultos * items[0].tarifa_adulto, 2 * 400_000 + 2000);
  });

  test("ajuste NEGATIVO (residuo a favor del cliente): también se pliega, resta de la tarifa", () => {
    const hab = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 400_000 });
    const aj = ajuste(-1000);
    const { items } = plegarAjusteRedondeoItems([hab, aj]);
    assert.equal(items.length, 1);
    assert.equal(items[0].tarifa_adulto, 399_500);
    assert.equal(items[0].tarifaAdultoOriginal, 400_000);
    assert.equal(items[0].adultos * items[0].tarifa_adulto, 2 * 400_000 - 1000);
  });

  test("ajuste que NO divide exacto entre 3 adultos: la tarifa por adulto queda con la precisión necesaria, pero el total de la fila sigue siendo exacto (entero)", () => {
    const hab = fila({ id: 1, descripcion: "1 hab Triple (3 pax) · A / B", adultos: 3, tarifa_adulto: 333_000 });
    const aj = ajuste(1000); // 1000 / 3 adultos no es un número entero de pesos
    const { items } = plegarAjusteRedondeoItems([hab, aj]);
    assert.equal(items.length, 1);
    const totalExacto = 3 * 333_000 + 1000;
    // El total de la fila (adultos × tarifa) reproduce EXACTAMENTE el total esperado, aunque la tarifa individual no sea un número "redondo".
    assert.ok(Math.abs(items[0].adultos * items[0].tarifa_adulto - totalExacto) < 1e-6);
    assert.notEqual(Math.round(items[0].tarifa_adulto * 100) / 100 * 3, totalExacto, "la tarifa truncada a centavos NO multiplicaría exacto — por eso hace falta la precisión completa");
  });

  test("DOS habitaciones reales: el ajuste se reparte proporcional al peso de cada una, nunca queda aparte; Σfilas = Σoriginal", () => {
    const h1 = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 400_000 }); // peso 800.000
    const h2 = fila({ id: 2, descripcion: "1 hab Triple (3 pax) · A / B", adultos: 3, tarifa_adulto: 350_000 }); // peso 1.050.000
    const aj = ajuste(1000, 3);
    const { items, plegado } = plegarAjusteRedondeoItems([h1, h2, aj]);
    assert.equal(plegado, true);
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.ajusteFusionado));
    const totalFilas = items.reduce((s, i) => s + i.adultos * i.tarifa_adulto, 0);
    assert.ok(Math.abs(totalFilas - (2 * 400_000 + 3 * 350_000 + 1000)) < 1e-6);
    // La tarifa que se MUESTRA (original) no cambia en ninguna de las dos habitaciones; solo el total de cada fila incluye su parte del ajuste.
    assert.equal(items.find((i) => i.id === 1)!.tarifaAdultoOriginal, 400_000);
    assert.equal(items.find((i) => i.id === 2)!.tarifaAdultoOriginal, 350_000);
  });

  test("DOS habitaciones con un residuo que NO divide exacto entre ellas NI entre sus adultos: ambas reciben su parte proporcional, Σ exacto", () => {
    const h1 = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 100_000 }); // peso 200.000
    const h2 = fila({ id: 2, descripcion: "1 hab Triple (3 pax) · A / B", adultos: 3, tarifa_adulto: 100_000 }); // peso 300.000
    const aj = ajuste(0.07, 3); // 7 centavos, no divide exacto entre 2 habitaciones de pesos 200.000/300.000 ni entre sus adultos
    const { items } = plegarAjusteRedondeoItems([h1, h2, aj]);
    const totalFilas = Math.round(items.reduce((s, i) => s + i.adultos * i.tarifa_adulto, 0) * 100) / 100;
    const totalEsperado = Math.round((2 * 100_000 + 3 * 100_000 + 0.07) * 100) / 100;
    assert.equal(totalFilas, totalEsperado);
  });

  test("sin habitación real candidata (solo servicio): no se pliega", () => {
    const servicio = fila({ id: 1, descripcion: "Servicio · Tour", adultos: 1, tarifa_adulto: 50_000 });
    const aj = ajuste(1000, 2);
    const { items, plegado } = plegarAjusteRedondeoItems([servicio, aj]);
    assert.equal(plegado, false);
    assert.equal(items.length, 2);
  });

  test("sin fila de ajuste: no cambia nada", () => {
    const hab = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 400_000 });
    const { items, plegado } = plegarAjusteRedondeoItems([hab]);
    assert.equal(plegado, false);
    assert.deepEqual(items, [hab]);
  });
});

// (ronda dic-2026, 5ª vuelta, instrucción del dueño) — `efectosAjusteRedondeoNeto` (hermana NETO, con
// `terminosNetoAjuste`): cada unidad del carrito conserva el SIGNO y la magnitud de SU PROPIO ajuste, incluso
// si dos ajustes se cancelan en el exigible combinado del documento — nunca se reparte un efecto combinado
// (que aquí sería cero) a ciegas entre las dos, perdiendo el signo de cada una.
describe("efectosAjusteRedondeoNeto (NETO, con terminosNetoAjuste)", () => {
  const terminos = { impuesto: 0, pct: 0.2, modoCompra: "neta" as const };

  test("dos unidades de USD 100 (2 adultos, comisión 20 %) con ajustes +USD 2 y −USD 2: cada una conserva SU PROPIO signo — totales $82 y $78, tarifa $40, exigible total $160", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 50, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 2, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 50, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: -2, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 200, terminos);
    assert.equal(efectos.get(202), 2, "la unidad A conserva su propio +USD 2, aunque el exigible combinado no cambie");
    assert.equal(efectos.get(502), -2, "la unidad B conserva su propio −USD 2");
    // El exigible total del documento (160, sin cambios respecto de las dos habitaciones sin ajuste) sigue
    // siendo exacto: 80+2 (unidad A) + 80−2 (unidad B) = 160.
    const sumaEfectos = [...efectos.values()].reduce((s, e) => s + e, 0);
    assert.equal(sumaEfectos, 0, "los dos efectos se cancelan en el TOTAL general — pero cada fila conserva el suyo");
  });

  test("dos unidades con ajustes del MISMO signo (+USD 2 cada una): el remanente del redondeo combinado se reparte entre las dos, nunca se pierde", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 50, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 2, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 50, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 2, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 200, terminos);
    // Liquidar el PVP combinado (204) traslada +USD 3 (no +USD 2 +USD 2 = 4): el remanente (−1) se reparte por
    // igual entre las dos unidades (mismo peso), USD 1,50 cada una.
    assert.equal(efectos.get(202), 1.5);
    assert.equal(efectos.get(502), 1.5);
    const sumaEfectos = [...efectos.values()].reduce((s, e) => s + e, 0);
    assert.equal(sumaEfectos, 3, "la suma de los efectos coincide EXACTO con el exigible real combinado");
  });

  // (ronda dic-2026, 6ª vuelta) — con pesos muy dispares (USD 0,25 vs. USD 0,01) el remanente del redondeo
  // combinado puede superar en magnitud al propio efecto de la unidad más chica: repartirlo proporcional por
  // peso (como antes) le daría a la unidad A más remanente del que su propio efecto admite sin cruzar el
  // cero. El remanente debe irse ENTERO a la unidad que ya comparte su signo (B, negativa), nunca invertir a A.
  test("unidades de USD 100 y USD 102,49 (comisión 20 %) con ajustes +USD 0,25 y −USD 0,01: el remanente no invierte el signo de ninguna — A sigue positiva, B negativa, Σ exacta", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 50, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.25, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Sencilla (1 pax) · C", adultos: 1, tarifa_adulto: 102.49, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: -0.01, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 202.49, terminos);
    assert.ok(efectos.get(202)! > 0, "la unidad A conserva un efecto POSITIVO: el remanente nunca se le reparte en contra de su propio signo");
    assert.equal(efectos.get(202), 0.25);
    assert.ok(efectos.get(502)! < 0, "la unidad B conserva un efecto NEGATIVO");
    assert.equal(Math.round(efectos.get(502)! * 100) / 100, -1.01, "con A protegida, el remanente completo (−USD 1) cae sobre B, que ya era negativa");
    const sumaEfectos = [...efectos.values()].reduce((s, e) => s + e, 0);
    assert.equal(Math.round(sumaEfectos * 100) / 100, -0.76, "la suma de los efectos coincide EXACTO con el exigible real combinado (162,49 − 161,73 invertido = −0,76)");
  });

  // (ronda dic-2026, 7ª vuelta) — la restricción se decide por el signo del AJUSTE ORIGINAL de cada unidad
  // (`ajusteCrudoFila`), no por el de su efecto propio ya liquidado: con BNC 0 y pct 20 % el PVP combinado
  // (202,49) no cruza ningún umbral de redondeo de comisión al sumarle el ajuste neto (+0,01 −0,01 = 0), así
  // que el remanente combinado es exactamente CERO — ninguna unidad necesita ceder nada a la otra y cada una
  // conserva su propio efecto limpio (igual a su propio ajuste original).
  test("unidades de USD 102,49 y USD 100 (comisión 20 %, BNC 0) con ajustes +USD 0,01 y −USD 0,01: cada una conserva su propio signo y el exigible total sigue en USD 162,49", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Sencilla (1 pax) · A", adultos: 1, tarifa_adulto: 102.49, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.01, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Sencilla (1 pax) · B", adultos: 1, tarifa_adulto: 100, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: -0.01, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 202.49, terminos);
    assert.ok(efectos.get(202)! > 0, "la primera unidad (USD 102,49) conserva un efecto POSITIVO");
    assert.equal(Math.round(efectos.get(202)! * 100) / 100, 0.01);
    assert.ok(efectos.get(502)! < 0, "la segunda unidad (USD 100) conserva un efecto NEGATIVO");
    assert.equal(Math.round(efectos.get(502)! * 100) / 100, -0.01);
    const sumaEfectos = [...efectos.values()].reduce((s, e) => s + e, 0);
    assert.equal(Math.round(sumaEfectos * 100) / 100, 0, "los dos ajustes se cancelan exacto: el exigible total sigue en USD 162,49 (162,49 + 0)");
  });

  // (ronda dic-2026, 8ª vuelta) — caso que SÍ admite una solución exacta con las DOS elegibles en signo
  // correcto: A (102,49, ajuste +0,01) queda ROTA por su propio redondeo (propio −0,99, signo contrario a su
  // ajuste); B (101, ajuste +0,25) queda LIMPIA (propio +0,25, ya correcto). El remanente combinado (+USD 1)
  // es EXACTAMENTE lo que A necesita para restaurarse a su propio ajuste original (+0,01) — nada queda para
  // B, que se mantiene en su propio efecto limpio. El reparto puramente proporcional (7ª vuelta) le daría a A
  // solo 4 centavos (insuficiente para cruzar el cero) y a B el resto de más: por eso hace falta restaurar
  // primero a la rota y repartir el sobrante después, no repartir todo de una sola vez por peso.
  test("unidades de USD 102,49 y USD 101 (comisión 20 %, BNC 0) con ajustes +USD 0,01 y +USD 0,25: AMBAS terminan positivas y suman exactamente USD 0,26", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Sencilla (1 pax) · A", adultos: 1, tarifa_adulto: 102.49, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.01, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Sencilla (1 pax) · B", adultos: 1, tarifa_adulto: 101, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.25, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 203.49, terminos);
    // Validación del signo de CADA resultado después de conciliar (no solo de la suma):
    assert.ok(efectos.get(202)! > 0, "la unidad de USD 102,49 conserva un efecto POSITIVO (se restauró a su propio ajuste original)");
    assert.ok(efectos.get(502)! > 0, "la unidad de USD 101 conserva un efecto POSITIVO (ya lo era, limpia)");
    assert.equal(Math.round(efectos.get(202)! * 100) / 100, 0.01, "restaurada EXACTO a su propio ajuste original (+USD 0,01)");
    assert.equal(Math.round(efectos.get(502)! * 100) / 100, 0.25, "sin tocar: ya era su propio ajuste original (+USD 0,25)");
    const sumaEfectos = [...efectos.values()].reduce((s, e) => s + e, 0);
    assert.equal(Math.round(sumaEfectos * 100) / 100, 0.26, "la suma coincide EXACTO con el exigible real combinado (+USD 0,26)");
  });

  // (ronda dic-2026, 9ª vuelta) — REGLA GENERAL: recuperar el signo de una unidad rota solo exige un centavo
  // en la dirección correcta, NUNCA restaurarla por completo. A (102,49, +0,45) y B (102,49, +0,75) quedan
  // ROTAS (propios −0,55 y −0,25: la comisión combinada de SU PROPIA liquidación individual sube de 20 a 21
  // en ambos casos, invirtiendo el signo); restaurarlas POR COMPLETO costaría USD 1 cada una (USD 2 en total),
  // pero el remanente combinado solo trae USD 1 — con la regla de la 8ª vuelta (restaurar TODO o nada) eso
  // habría tirado la solución entera al reparto proporcional simple y dejado a A en signo negativo (ver el
  // cálculo en el comentario de la función). El MÍNIMO para cruzar el cero (1 centavo cada una) sí cabe
  // (56 + 26 = 82 centavos ≤ 100 centavos del remanente): se les da ese mínimo y el sobrante (18 centavos) se
  // reparte proporcional por peso entre las dos. C (102,51, ajuste CERO) no tiene signo que proteger — su
  // ajuste original es 0, nunca es "elegible" — y debe quedar completamente intacta.
  test("unidades de USD 102,49, USD 102,49 y USD 102,51 (comisión 20 %, BNC 0) con ajustes +USD 0,45, +USD 0,75 y cero: las dos primeras quedan positivas y suman USD 0,20; la tercera queda intacta", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Sencilla (1 pax) · A", adultos: 1, tarifa_adulto: 102.49, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.45, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Sencilla (1 pax) · B", adultos: 1, tarifa_adulto: 102.49, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.75, orden: 502 });
    const habC = fila({ id: 3, descripcion: "1 hab Sencilla (1 pax) · C", adultos: 1, tarifa_adulto: 102.51, orden: 600 });
    const ajC = fila({ id: 802, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0, orden: 802 });
    const items = [habA, ajA, habB, ajB, habC, ajC];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 307.49, terminos);

    // Validación del signo de CADA resultado después de conciliar (no solo de la suma):
    assert.ok(efectos.get(202)! > 0, "la unidad A (+USD 0,45) termina POSITIVA — no hace falta restaurarla por completo");
    assert.ok(efectos.get(502)! > 0, "la unidad B (+USD 0,75) termina POSITIVA");
    const sumaAB = Math.round((efectos.get(202)! + efectos.get(502)!) * 100) / 100;
    assert.equal(sumaAB, 0.20, "las dos primeras suman EXACTO el exigible real combinado (+USD 0,20)");

    // La tercera unidad (ajuste cero, sin signo que proteger) queda intacta.
    assert.equal(efectos.get(802), 0, "la tercera unidad (ajuste cero) no recibe nada — su efecto NETO sigue en 0");

    // Y, por construcción de `plegarAjusteRedondeoNetoValores` (efecto 0 ⇒ `repartoProporcionalConSigno`
    // devuelve puros ceros), un efecto 0 nunca toca la tarifa por adulto de la habitación real de C: sus
    // propias filas quedan intactas.
    const pesosC = [Math.round(habC.adultos * habC.tarifa_adulto * 100)];
    assert.deepEqual(repartoProporcionalConSigno(Math.round(efectos.get(802)! * 100), pesosC), [0], "ningún centavo se mueve hacia la tarifa por adulto de C");
  });

  // (ronda dic-2026, 10ª vuelta) — REGLA GENERAL definitiva: el remanente combinado es CERO aquí (la suma de
  // los efectos propios −0,99 y +1,50 ya coincide con el exigible real +0,51), así que las rondas 6ª-9ª no
  // hacían NADA (sin remanente no había "nada que repartir") y dejaban a A en signo negativo. Esta ronda mira
  // el EXIGIBLE TOTAL, no solo el remanente: A (rota, piso +1 centavo) le TOMA importe a B (limpia, propio
  // +USD 1,50, con sobrante de USD 1,49 sobre su propio piso) — ambas conservan al menos un centavo de su
  // propio signo original (A en +1, B en +50) y la suma sigue siendo exacta.
  test("unidades de USD 102,49 y USD 100 (comisión 20 %, BNC 0) con ajustes +USD 0,01 y +USD 1,50: AMBAS quedan positivas, suman USD 0,51 y el exigible sigue en USD 163", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Sencilla (1 pax) · A", adultos: 1, tarifa_adulto: 102.49, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.01, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Sencilla (1 pax) · B", adultos: 1, tarifa_adulto: 100, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 1.5, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    const efectos = efectosAjusteRedondeoNeto(items, 1, 202.49, terminos);

    // Validación del signo de CADA resultado después de conciliar (no solo de la suma):
    assert.ok(efectos.get(202)! > 0, "la unidad A (USD 102,49) queda POSITIVA — B le cedió el importe que necesitaba");
    assert.ok(efectos.get(502)! > 0, "la unidad B (USD 100) sigue POSITIVA — cedió parte de su sobrante, nunca cruzó su propio cero");
    assert.equal(Math.round(efectos.get(202)! * 100) / 100, 0.01, "A recibe EXACTO el mínimo de un centavo para cruzar el cero");
    assert.equal(Math.round(efectos.get(502)! * 100) / 100, 0.5, "B conserva el resto de su propio efecto (1,50 − 1,00 cedido)");
    const sumaEfectos = Math.round((efectos.get(202)! + efectos.get(502)!) * 100) / 100;
    assert.equal(sumaEfectos, 0.51, "la suma coincide EXACTO con el exigible real combinado (+USD 0,51)");

    // El exigible total del documento (sin ajuste: USD 162,49) más el efecto conciliado sigue en USD 163,00.
    const sinAjuste = { impuesto: 0, pct: 0.2, modoCompra: "neta" as const };
    const exigibleSinAjuste = (202.49 - Math.round(202.49 * sinAjuste.pct));
    assert.equal(Math.round((exigibleSinAjuste + sumaEfectos) * 100) / 100, 163, "el exigible total del documento sigue en USD 163");
  });

  // (ronda dic-2026, 11ª vuelta) — ESPEJO negativo del caso anterior, el que expuso el defecto de aplicar
  // `distribuirReduccionConTope` sin signo: dos unidades de USD 102 (2 adultos cada una) con ajustes −USD 2
  // en AMBAS. Las dos quedan limpias (propio −USD 1 cada una, ver más abajo) pero del MISMO signo que el
  // remanente combinado es POSITIVO (+USD 1) — nadie puede "crecer" en la dirección del remanente sin riesgo
  // (ambas son negativas), así que entra al reparto por transferencia: sin el signo correcto, el código
  // ANTERIOR las alejaba de cero (invirtiendo también la suma) en vez de acercarlas; con la corrección, cada
  // una queda en exactamente −USD 1,50 y la tarifa NETO por adulto (40,75, calculada ANTES del ajuste, sobre
  // el exigible combinado sin ajuste de USD 163 entre los 4 adultos) nunca se toca — solo el TOTAL de cada
  // fila absorbe el efecto.
  test("ESPEJO negativo: dos unidades de USD 102 (2 adultos cada una, comisión 20 %, BNC 0) con ajustes −USD 2 en ambas: cada efecto es −USD 1,50, la tarifa NETO por adulto queda en USD 40,75 y las filas suman el exigible de USD 160", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, ninos: 0, tarifa_adulto: 51, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: -2, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Doble (2 pax) · C / D", adultos: 2, ninos: 0, tarifa_adulto: 51, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: -2, orden: 502 });
    const items = [habA, ajA, habB, ajB];

    // PVP combinado sin ajuste 204 (comisión 41) → con ajuste 200 (comisión 40): exigible real 160 (lo que
    // deben sumar las filas) — el efecto combinado es 160 − (204 − 41) = 160 − 163 = −3.
    const efectos = efectosAjusteRedondeoNeto(items, 1, 204, terminos);
    assert.ok(efectos.get(202)! < 0, "la unidad A conserva un efecto NEGATIVO");
    assert.ok(efectos.get(502)! < 0, "la unidad B conserva un efecto NEGATIVO");
    assert.equal(Math.round(efectos.get(202)! * 100) / 100, -1.5, "efecto A exacto: −USD 1,50");
    assert.equal(Math.round(efectos.get(502)! * 100) / 100, -1.5, "efecto B exacto: −USD 1,50");
    const sumaEfectos = Math.round((efectos.get(202)! + efectos.get(502)!) * 100) / 100;
    assert.equal(sumaEfectos, -3, "Σ efectos coincide EXACTO con el efecto real combinado (−USD 3)");

    // La tarifa NETO por adulto se calcula ANTES del ajuste, sobre el exigible COMBINADO sin ajuste (163)
    // entre los 4 adultos de las dos habitaciones — nunca con el peso del ajuste mezclado (ver cabecera del
    // archivo): 163 / 4 = 40,75 para CADA adulto, en las dos filas por igual.
    const valores = valoresNetosDocumento([habA, habB], 163);
    assert.ok(valores);
    assert.equal(valores!.get(1)!.tarifaAdulto, 40.75);
    assert.equal(valores!.get(2)!.tarifaAdulto, 40.75);

    // El ajuste se pliega SOLO en el total de cada fila — nunca en la tarifa por adulto que se muestra.
    const plegados = plegarAjusteRedondeoNetoValores(items, valores!, efectos);
    assert.equal(plegados.get(1)!.total, 80, "fila A: 2×40,75 (81,50) + su propio efecto (−1,50) = 80");
    assert.equal(plegados.get(2)!.total, 80, "fila B: igual, 80");
    assert.equal(plegados.get(1)!.tarifaAdulto, 40.75, "la tarifa por adulto NUNCA cambia por el ajuste");
    assert.equal(plegados.get(2)!.tarifaAdulto, 40.75);
    const sumaFilas = plegados.get(1)!.total + plegados.get(2)!.total;
    assert.equal(sumaFilas, 160, "las filas suman EXACTO el exigible real: USD 160");
  });

  // (ronda dic-2026) — caso HISTÓRICO (regla "historica", el ejemplo YA documentado en la cabecera de
  // `efectoAjusteRedondeoNeto.ts`): PVP USD 180 (2 adultos, 90 cada uno), BNC USD 101, comisión 20 % → NETO
  // sin ajuste 164,00 (tarifa 82,00 por adulto). Con +USD 2 el efecto es limpio (+2 → total 166,00); con
  // −USD 2 el redondeo de la comisión lo recorta a solo −1 (total 163,00, NO 162,00) — la MISMA asimetría de
  // siempre, byte a byte, pasando "historica" explícito (nunca "actual", que no cambiaría nada aquí porque es
  // COP-equivalente de todas formas, pero deja constancia de que la regla histórica sigue produciendo
  // EXACTAMENTE lo mismo que producía antes de esta ronda).
  describe("caso HISTÓRICO (regla 'historica' explícita): PVP USD 180, BNC 101, comisión 20 % — tarifa 82,00, totales 166,00/163,00", () => {
    const terminosHist = { impuesto: 101, pct: 0.2, modoCompra: "neta" as const, regla: "historica" as const };
    for (const [ajusteCrudo, totalEsperado] of [[2, 166], [-2, 163]] as const) {
      test(`ajuste ${ajusteCrudo > 0 ? "+" : ""}USD ${ajusteCrudo}: tarifa por adulto SIGUE en USD 82,00, el total de la fila pasa a USD ${totalEsperado}`, () => {
        const habA = fila({ id: 1, descripcion: "1 hab Doble (2 pax) · A / B", adultos: 2, tarifa_adulto: 90, orden: 0 });
        const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: ajusteCrudo, orden: 202 });
        const items = [habA, ajA];
        const efectos = efectosAjusteRedondeoNeto(items, 1, 180, terminosHist);

        const valores = valoresNetosDocumento([habA], 164); // NETO sin ajuste: 180 − round(79×20%)=16 → 164
        assert.ok(valores);
        const tarifaAntes = valores!.get(1)!.tarifaAdulto;
        assert.equal(tarifaAntes, 82, "tarifa NETO por adulto, ANTES del ajuste: USD 82,00 (164 / 2 adultos)");

        const plegados = plegarAjusteRedondeoNetoValores(items, valores!, efectos);
        assert.equal(plegados.get(1)!.total, totalEsperado, `el total de la fila pasa a USD ${totalEsperado} (solo el TOTAL absorbe el ajuste)`);
        assert.equal(plegados.get(1)!.tarifaAdulto, tarifaAntes, "la tarifa por adulto sigue en USD 82,00 — UN SOLO importe, nunca tocado por el ajuste");
      });
    }
  });

  // ⚠️ Caso verificado DOCUMENTADO, sin implementar: NO hay reparto (de ningún tipo) capaz de conservar el
  // signo de las dos unidades a la vez cuando comparten signo pero el efecto COMBINADO cae del lado contrario
  // — la suma de dos positivos no puede ser negativa. Se deja constancia del ejemplo real para que el dueño
  // decida el criterio de desempate (cuál unidad "cede" primero) antes de implementarlo; hoy el código cae al
  // reparto entre todas las unidades (ninguna es "elegible") y ambas terminan negativas.
  test("IMPOSIBLE (documentado): dos ajustes ORIGINALES positivos con efecto COMBINADO negativo — ninguna puede terminar positiva, sin importar el reparto", () => {
    const habA = fila({ id: 1, descripcion: "1 hab Sencilla (1 pax) · A", adultos: 1, tarifa_adulto: 104.00, orden: 0 });
    const ajA = fila({ id: 202, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.01, orden: 202 });
    const habB = fila({ id: 2, descripcion: "1 hab Sencilla (1 pax) · B", adultos: 1, tarifa_adulto: 48.49, orden: 300 });
    const ajB = fila({ id: 502, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: 0.01, orden: 502 });
    const items = [habA, ajA, habB, ajB];
    // PVP combinado sin ajuste 152,49 (comisión 30) → con ajuste 152,51 (comisión 31, cruza el umbral de
    // redondeo): efecto combinado = (152,51−31) − (152,49−30) = 121,51 − 122,49 = −0,98.
    const efectos = efectosAjusteRedondeoNeto(items, 1, 152.49, terminos);
    const sumaEfectos = Math.round([...efectos.values()].reduce((s, e) => s + e, 0) * 100) / 100;
    assert.equal(sumaEfectos, -0.98, "el exigible real combinado SOLO admite −USD 0,98 — nunca algo ≥ 0, aunque ambos ajustes originales sean positivos");
    // Prueba de la imposibilidad en sí: NINGÚN reparto (proporcional, por elegibilidad, o cualquier otro)
    // puede hacer que ambas queden positivas, porque su suma está fijada en un número negativo.
    assert.ok(sumaEfectos < 0, "sin importar cómo se reparta, dos unidades positivas no pueden sumar un número negativo");
    // El código actual (sin criterio de desempate) cae al reparto entre todas las unidades: ambas acaban
    // negativas. Esto NO es el objetivo (lo ideal sería que al menos una preservara su signo), pero es
    // consecuencia de la imposibilidad matemática, no un defecto nuevo — se deja documentado para el dueño.
    assert.ok(efectos.get(202)! < 0 && efectos.get(502)! < 0, "hoy ambas terminan negativas — pendiente de una regla de desempate del dueño");
  });
});

// (ronda dic-2026, 11ª vuelta) — invariante GENERAL, independiente del caso: sin importar la combinación de
// signos de los ajustes originales (todos positivos, todos negativos, mixtos, o con algún ajuste en cero),
// la suma de los efectos devueltos SIEMPRE coincide, en centavos, con el efecto real de liquidar el PVP
// combinado completo (`efectoAjusteRedondeoNeto` sobre el bruto y el ajuste TOTAL) — el mismo cálculo que ya
// usa `efectosAjusteRedondeoNeto` internamente para fijar el objetivo, verificado aquí desde AFUERA para no
// repetir la misma fórmula con el mismo sesgo. Esta es la prueba que habría atrapado el defecto de la 10ª
// vuelta (perdía la suma exacta, no solo el signo, en el caso espejo negativo).
describe("efectosAjusteRedondeoNeto — Σ efectos = efecto combinado real, en centavos (matriz de signos)", () => {
  const terminos = { impuesto: 0, pct: 0.2, modoCompra: "neta" as const };
  const casos: { nombre: string; unidades: { pvp: number; ajuste: number }[] }[] = [
    { nombre: "dos ajustes POSITIVOS", unidades: [{ pvp: 100, ajuste: 0.3 }, { pvp: 101, ajuste: 0.2 }] },
    { nombre: "dos ajustes NEGATIVOS (el caso espejo)", unidades: [{ pvp: 102, ajuste: -2 }, { pvp: 102, ajuste: -2 }] },
    { nombre: "MIXTO: uno positivo y uno negativo", unidades: [{ pvp: 100, ajuste: 0.25 }, { pvp: 102.49, ajuste: -0.01 }] },
    { nombre: "un ajuste en CERO junto a uno positivo", unidades: [{ pvp: 100, ajuste: 3 }, { pvp: 50, ajuste: 0 }] },
    { nombre: "un ajuste en CERO junto a uno negativo", unidades: [{ pvp: 100, ajuste: -3 }, { pvp: 50, ajuste: 0 }] },
    { nombre: "tres unidades: positivo, negativo y cero a la vez", unidades: [{ pvp: 100, ajuste: 5 }, { pvp: 100, ajuste: -3 }, { pvp: 50, ajuste: 0 }] },
    { nombre: "todos los ajustes en CERO", unidades: [{ pvp: 100, ajuste: 0 }, { pvp: 80, ajuste: 0 }] },
    { nombre: "rotas de ambos signos a la vez (umbrales de redondeo cruzados en direcciones opuestas)", unidades: [{ pvp: 102.49, ajuste: 0.01 }, { pvp: 102, ajuste: -2 }] },
  ];

  for (const caso of casos) {
    test(`${caso.nombre}: Σ efectos coincide con la liquidación global, en centavos`, () => {
      const items: ReturnType<typeof fila>[] = [];
      let id = 1;
      caso.unidades.forEach((u, idx) => {
        items.push(fila({ id: id++, descripcion: `1 hab Sencilla (1 pax) · ${idx}`, adultos: 1, tarifa_adulto: u.pvp, orden: idx * 300 }));
        items.push(fila({ id: id++, descripcion: DESCRIPCION_AJUSTE_REDONDEO, adultos: 1, tarifa_adulto: u.ajuste, orden: idx * 300 + 202 }));
      });
      const brutoTotal = caso.unidades.reduce((s, u) => s + u.pvp, 0);
      const ajusteTotal = caso.unidades.reduce((s, u) => s + u.ajuste, 0);
      const efectos = efectosAjusteRedondeoNeto(items, 1, brutoTotal, terminos);
      const esperado = efectoAjusteRedondeoNeto(brutoTotal, ajusteTotal, terminos);
      assert.ok(esperado.ok, caso.nombre);
      const sumaEfectosCent = Math.round([...efectos.values()].reduce((s, e) => s + e, 0) * 100);
      const esperadoCent = Math.round((esperado as { ok: true; efecto: number }).efecto * 100);
      assert.equal(sumaEfectosCent, esperadoCent, `${caso.nombre}: Σ efectos (${sumaEfectosCent} ¢) debe coincidir con el efecto real combinado (${esperadoCent} ¢)`);
    });
  }
});
