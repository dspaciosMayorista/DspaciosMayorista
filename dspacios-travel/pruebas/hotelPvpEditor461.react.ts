// Se ejecuta con el arnés React (loader + jsdom). NO entra en test:unit.
//
// #461 (365) — Editor de hoteles por vigencia con «Precio de venta del proveedor»: el selector y la regla, los precios de venta (estancia incluida y noches adicionales)
// que se cargan, se guardan por la envoltura atómica y se vuelven a abrir, y la NO regresión de la modalidad de siempre (neto → la RPC de siempre).
import { montar, clic, escribir, esperar, usarBD, dom } from "./support/fechaNegocioArnes.ts";
import { test, describe, afterEach, after } from "node:test";
import assert from "node:assert/strict";

const React = await import("react");
const { HotelesVigenciaEditor } = await import("../app/(dashboard)/dashboard/producto/programas/[id]/HotelesVigenciaEditor.tsx");
const h = React.createElement;

const txt = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const PROGRAMA = { moneda: "COP", pct_mk: 0.25, pct_fee_tarjeta: 0.03, asistencia_medica_dia: 5, dias: 4, proveedor_id: 9 };
const por = (o: Record<string, number | null> = {}) => ({ sencilla: null, doble: null, triple: null, multiple: null, nino: null, ...o });

const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const boton = (raiz: ParentNode, t: RegExp) => [...raiz.querySelectorAll("button")].find((b) => t.test(txt(b)) || t.test(b.getAttribute("aria-label") ?? "")) as HTMLButtonElement | undefined;
async function elegir(sel: HTMLSelectElement, valor: string) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(sel, valor);
    sel.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

function persistir(bd: ReturnType<typeof usarBD>, args: Record<string, unknown>) {
  const lista = args.p_hoteles as Record<string, unknown>[];
  const t = (n: string) => bd.tablas.get(n) ?? [];
  let id = Math.max(100, ...t("programa_hoteles").map((f) => Number(f.id) || 0));
  bd.tablas.set("programa_hoteles", []); bd.tablas.set("programa_hotel_precios", []); bd.tablas.set("programa_hotel_noches", []);
  lista.forEach((hh, orden) => {
    const hid = (hh.id as number | null) ?? ++id;
    t("programa_hoteles").push({ id: hid, programa_id: args.p_programa_id, orden, nombre: hh.nombre });
    for (const b of hh.base as Record<string, unknown>[]) t("programa_hotel_precios").push({ id: ++id, hotel_id: hid, ...b });
    for (const n of hh.noches as Record<string, unknown>[]) t("programa_hotel_noches").push({ id: ++id, hotel_id: hid, ...n });
  });
}
function conRpc(modoGuardado: "neto" | "pvp_proveedor") {
  const clasica: Record<string, unknown>[] = [];
  const envoltura: Record<string, unknown>[] = [];
  const bd: ReturnType<typeof usarBD> = usarBD(
    { programas: [{ id: 3, modo_precio_matriz: modoGuardado }] },
    {
      guardar_programa_hoteles: (args) => { clasica.push(args); persistir(bd, args); return null; },
      programa_guardar_hoteles_precio_proveedor: (args) => { envoltura.push(args); persistir(bd, args); return null; },
    },
  );
  return { bd, clasica, envoltura };
}

const catalogo = (modo: "neto" | "pvp_proveedor") => ({
  hoteles: [{ id: 1, nombre: "Hotel Playa", zona: "Playa", tipoHabitacion: "Vista mar", maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null }],
  base: [{ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: modo === "neto" ? por({ doble: 600000, nino: 300000 }) : por(), pvp: modo === "pvp_proveedor" ? por({ doble: 1000000, nino: 500000 }) : undefined }],
  noches: [{ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", unidad: "persona", neto: modo === "neto" ? por({ doble: 100000, nino: 50000 }) : por(), pvp: modo === "pvp_proveedor" ? por({ doble: 120000, nino: 60000 }) : undefined }],
});

/** Envoltorio con el estado que en producción vive en ProgramaEditor (modalidad y regla compartidas entre pestañas). */
function Envoltorio({ modoInicial, cat, programaConModoGuardado }: { modoInicial: "neto" | "pvp_proveedor"; cat: unknown; programaConModoGuardado?: "neto" | "pvp_proveedor" }) {
  const [modo, setModo] = React.useState<"neto" | "pvp_proveedor">(modoInicial);
  const [reglaModo, setReglaModo] = React.useState<"pct" | "impuesto" | "ninguno">("pct");
  const [valor, setValor] = React.useState("20");
  const [pct, setPct] = React.useState("10");
  return h(HotelesVigenciaEditor as never, {
    programaId: 3, programa: programaConModoGuardado ? { ...PROGRAMA, modo_precio_matriz: programaConModoGuardado } : PROGRAMA, proveedores: [{ id: 9, nombre: "Operador Andes" }], catalogo: cat,
    precio: { modo, setModo, reglaModo, setReglaModo, valor, setValor, pctComision: pct, setPctComision: setPct },
  });
}
const montarEditor = (modo: "neto" | "pvp_proveedor", cat: unknown) => montar(h(Envoltorio as never, { modoInicial: modo, cat }));

describe("HotelesVigenciaEditor · precio de venta del proveedor (#461, 365)", () => {
  let desmontar: (() => Promise<void>) | undefined;
  afterEach(async () => { await desmontar?.(); desmontar = undefined; });
  after(() => dom.window.close());

  test("NETO (como siempre): sin regla visible, los precios son netos con su PVP con markup, y guardar llama a la RPC de siempre sin precio de venta", async () => {
    const { clasica, envoltura } = conRpc("neto");
    const m = await montarEditor("neto", catalogo("neto"));
    desmontar = m.desmontar;
    const raiz = m.contenedor as HTMLElement;
    assert.ok(raiz.querySelector('select[aria-label="Precio que da el proveedor"]'), "el selector existe");
    assert.equal(raiz.querySelector('[data-testid="regla-pvp-hotel"]'), null, "sin regla en neto");
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    const d = dialogo()!;
    assert.match(txt(d), /Precio base · neto por persona/);
    const base = d.querySelector('[aria-label="Vigencia base 1 de Hotel Playa"]') as HTMLElement;
    assert.match(txt(base), /PVP \$ ?825\.000/, "600.000 con markup, fee y asistencia: el PVP de siempre");
    await clic(boton(d, /^Guardar$/), "Guardar");
    await esperar(() => clasica.length + envoltura.length > 0 && !dialogo());
    assert.equal(envoltura.length, 0, "la modalidad de siempre NO usa la envoltura");
    assert.equal(clasica.length, 1);
    const [hotel] = clasica[0].p_hoteles as { base: Record<string, unknown>[]; noches: Record<string, unknown>[] }[];
    assert.equal(hotel.base[0].neto_doble, 600000);
    assert.equal(hotel.base[0].pvp_proveedor_doble, null, "el otro juego viaja también (vacío aquí: este hotel nunca tuvo precio de venta)");
  });

  test("PRECIO DE VENTA: muestra y edita el precio de venta (no el neto), con su desglose de pago; guarda por la envoltura con modalidad + regla; reabre con lo guardado", async () => {
    const { bd, clasica, envoltura } = conRpc("pvp_proveedor");
    const m = await montarEditor("pvp_proveedor", catalogo("pvp_proveedor"));
    desmontar = m.desmontar;
    const raiz = m.contenedor as HTMLElement;
    assert.ok(raiz.querySelector('[data-testid="regla-pvp-hotel"]'), "con precio de venta aparece la regla");
    assert.equal((raiz.querySelector('select[aria-label="Base comisionable"]') as HTMLSelectElement).value, "pct");
    assert.equal((raiz.querySelector('input[aria-label="% comisión del proveedor"]') as HTMLInputElement).value, "10");

    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    let d = dialogo()!;
    assert.match(txt(d), /Precio base · precio de venta del proveedor/);
    const base = () => d.querySelector('[aria-label="Vigencia base 1 de Hotel Playa"]') as HTMLElement;
    const dobleBase = [...base().querySelectorAll('input[inputmode="decimal"]')][1] as HTMLInputElement;
    assert.equal(dobleBase.value, "1000000", "se carga el precio de venta guardado, no el neto");
    // PVP = lo ingresado con el fee del programa como margen (1.000.000 / 0,97 = 1.030.928 → 1.031.000; sin markup) y a pagar = precio − comisión del proveedor (10 % de (1.000.000 − 20 %)).
    assert.match(txt(base()), /PVP \$ ?1\.031\.000 · A pagar \$ ?920\.000/);
    const noche = () => d.querySelector('[aria-label="Vigencia de noche adicional 1 de Hotel Playa"]') as HTMLElement;
    assert.match(txt(noche()), /PVP \$ ?124\.000 por persona · A pagar \$ ?110\.400/);

    await escribir(dobleBase, "1100000");
    assert.match(txt(base()), /PVP \$ ?1\.135\.000 · A pagar \$ ?1\.012\.000/);
    await clic(boton(d, /^Guardar$/), "Guardar");
    await esperar(() => clasica.length + envoltura.length > 0 && !dialogo());
    assert.equal(clasica.length, 0, "con precio de venta guarda por la envoltura atómica");
    assert.equal(envoltura.length, 1);
    assert.deepEqual(envoltura[0].p_regla, { modoPrecioProveedor: "pvp_proveedor", modo: "pct", valor: 20, pctComision: 10 });
    const [hotel] = envoltura[0].p_hoteles as { base: Record<string, unknown>[]; noches: Record<string, unknown>[] }[];
    assert.equal(hotel.base[0].pvp_proveedor_doble, 1100000);
    assert.equal(hotel.base[0].pvp_proveedor_nino, 500000);
    assert.equal(hotel.base[0].neto_doble, null, "el otro juego viaja también (vacío aquí: este hotel nunca tuvo neto)");
    assert.equal(hotel.noches[0].pvp_proveedor_doble, 120000);
    assert.ok((bd.tablas.get("programa_hotel_precios") ?? []).length === 1, "quedó persistido");

    // Reabrir: el estado local conserva lo guardado.
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar de nuevo");
    d = dialogo()!;
    assert.equal(([...base().querySelectorAll('input[inputmode="decimal"]')][1] as HTMLInputElement).value, "1100000");
  });

  test("regla: sin % de comisión explícito no se puede guardar (0 sí); «tarifa completa» y «− monto» cambian el desglose; cambiar de modalidad NO reinterpreta los números", async () => {
    const { envoltura } = conRpc("pvp_proveedor");
    const m = await montarEditor("pvp_proveedor", { ...catalogo("pvp_proveedor"), base: [{ ...catalogo("pvp_proveedor").base[0], neto: por({ doble: 600000 }) }] });
    desmontar = m.desmontar;
    const raiz = m.contenedor as HTMLElement;
    await escribir(raiz.querySelector('input[aria-label="% comisión del proveedor"]') as HTMLInputElement, "");
    assert.match(txt(raiz.querySelector('[data-testid="precio-proveedor-hotel"]')), /Indica el % de comisión del proveedor/);
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    const d = dialogo()!;
    assert.equal((boton(d, /^Guardar$/) as HTMLButtonElement).disabled, true, "sin % explícito no se guarda");
    await escribir(raiz.querySelector('input[aria-label="% comisión del proveedor"]') as HTMLInputElement, "0");
    assert.equal((boton(d, /^Guardar$/) as HTMLButtonElement).disabled, false, "0 % explícito sí");
    await escribir(raiz.querySelector('input[aria-label="% comisión del proveedor"]') as HTMLInputElement, "10");

    await elegir(raiz.querySelector('select[aria-label="Base comisionable"]') as HTMLSelectElement, "ninguno");
    const base = d.querySelector('[aria-label="Vigencia base 1 de Hotel Playa"]') as HTMLElement;
    assert.match(txt(base), /PVP \$ ?1\.031\.000 · A pagar \$ ?900\.000/, "tarifa completa: comisión 10 % de 1.000.000");
    await elegir(raiz.querySelector('select[aria-label="Base comisionable"]') as HTMLSelectElement, "impuesto");
    await escribir(raiz.querySelector('input[aria-label="Valor de la regla"]') as HTMLInputElement, "200000");
    assert.match(txt(base), /A pagar \$ ?920\.000/, "tarifa − monto fijo 200.000: base 800.000, comisión 80.000");

    // Cambiar a neto: se muestran los netos guardados (600.000), NO los precios de venta reinterpretados.
    await clic(boton(d, /^Cancelar$/), "Cancelar");
    await elegir(raiz.querySelector('select[aria-label="Precio que da el proveedor"]') as HTMLSelectElement, "neto");
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar en neto");
    const d2 = dialogo()!;
    const dobleNeto = [...(d2.querySelector('[aria-label="Vigencia base 1 de Hotel Playa"]') as HTMLElement).querySelectorAll('input[inputmode="decimal"]')][1] as HTMLInputElement;
    assert.equal(dobleNeto.value, "600000", "el neto guardado vuelve tal cual");
    assert.equal(envoltura.length, 0);
  });
});

describe("HotelesVigenciaEditor · modalidad guardada ≠ modalidad del borrador (#461, 365)", () => {
  let desmontar: (() => Promise<void>) | undefined;
  afterEach(async () => { await desmontar?.(); desmontar = undefined; });
  after(() => dom.window.close());

  test("el programa se guardó en «precio de venta» y el usuario vuelve a «Neto» en pantalla: el desglose usa el NETO escrito (con markup), no el precio de venta que quedó cargado", async () => {
    const m = await montar(h(Envoltorio as never, { modoInicial: "pvp_proveedor", cat: catalogo("pvp_proveedor"), programaConModoGuardado: "pvp_proveedor" }));
    desmontar = m.desmontar;
    const raiz = m.contenedor as HTMLElement;
    await elegir(raiz.querySelector('select[aria-label="Precio que da el proveedor"]') as HTMLSelectElement, "neto");
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    const d = dialogo()!;
    const base = d.querySelector('[aria-label="Vigencia base 1 de Hotel Playa"]') as HTMLElement;
    await escribir([...base.querySelectorAll('input[inputmode="decimal"]')][1] as HTMLInputElement, "600000");
    assert.match(txt(base), /PVP \$ ?825\.000/, "600.000 neto con markup, fee y asistencia del programa; no el precio de venta de 1.000.000 que seguía cargado");
  });
});

describe("HotelesVigenciaEditor · los dos juegos de tarifas se conservan (366)", () => {
  let desmontar: (() => Promise<void>) | undefined;
  afterEach(async () => { await desmontar?.(); desmontar = undefined; });
  after(() => dom.window.close());

  const ambos = () => ({
    hoteles: [{ id: 1, nombre: "Hotel Playa", zona: "Playa", tipoHabitacion: "Vista mar", maxPaxHabitacion: 4, maxMenoresHabitacion: 2, proveedorId: null }],
    base: [{ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", modalidad: "privado", bajoSolicitud: false, neto: por({ doble: 600000, nino: 300000 }), pvp: por({ doble: 1000000, nino: 500000 }) }],
    noches: [{ id: 1, hotelId: 1, desde: "2027-03-01", hasta: "2027-03-31", unidad: "persona", neto: por({ doble: 100000, nino: 50000 }), pvp: por({ doble: 120000, nino: 60000 }) }],
  });
  type Hot = { base: Record<string, unknown>[]; noches: Record<string, unknown>[] };

  test("guardar editando UNA modalidad envía intactos los DOS juegos (estancia y noche): NETO → precio de venta → NETO y el reverso", async () => {
    const { bd, envoltura, clasica } = conRpc("neto");
    const m = await montarEditor("neto", ambos());
    desmontar = m.desmontar;
    const raiz = m.contenedor as HTMLElement;
    const B = "Vigencia base 1 de Hotel Playa", N = "Vigencia de noche adicional 1 de Hotel Playa";
    const doble = (aria: string) => [...(document.querySelector(`[aria-label="${aria}"]`) as HTMLElement).querySelectorAll('input[inputmode="decimal"]')][1] as HTMLInputElement;
    // 1) NETO: se edita el neto de la estancia; el precio de venta guardado debe viajar sin cambios.
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    await escribir(doble(B), "650000");
    await clic([...dialogo()!.querySelectorAll("button")].find((b) => txt(b) === "Guardar"), "Guardar");
    await esperar(() => clasica.length + envoltura.length > 0 && !dialogo());
    let hot = (clasica[0].p_hoteles as Hot[])[0];
    assert.deepEqual([hot.base[0].neto_doble, hot.base[0].pvp_proveedor_doble, hot.base[0].pvp_proveedor_nino, hot.noches[0].neto_doble, hot.noches[0].pvp_proveedor_doble], [650000, 1000000, 500000, 100000, 120000]);
    // 2) a precio de venta: se edita el precio de venta de la noche; los netos (estancia y noche) viajan sin cambios.
    await elegir(raiz.querySelector('select[aria-label="Precio que da el proveedor"]') as HTMLSelectElement, "pvp_proveedor");
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    await escribir(doble(N), "125000");
    await clic([...dialogo()!.querySelectorAll("button")].find((b) => txt(b) === "Guardar"), "Guardar");
    await esperar(() => envoltura.length > 0 && !dialogo());
    hot = (envoltura[0].p_hoteles as Hot[])[0];
    assert.deepEqual([hot.base[0].neto_doble, hot.base[0].neto_nino, hot.base[0].pvp_proveedor_doble, hot.noches[0].neto_doble, hot.noches[0].neto_nino, hot.noches[0].pvp_proveedor_doble], [650000, 300000, 1000000, 100000, 50000, 125000]);
    assert.deepEqual(envoltura[0].p_regla, { modoPrecioProveedor: "pvp_proveedor", modo: "pct", valor: 20, pctComision: 10 });
    // 3) de vuelta a NETO (sin recargar): ambos juegos siguen completos. (La base simulada ahora guarda la modalidad que dejó el paso 2.)
    bd.tablas.set("programas", [{ id: 3, modo_precio_matriz: "pvp_proveedor" }]);
    await elegir(raiz.querySelector('select[aria-label="Precio que da el proveedor"]') as HTMLSelectElement, "neto");
    await clic(boton(raiz, /Editar Hotel Playa/), "Editar");
    assert.equal(doble(B).value, "650000", "el neto sigue en pantalla");
    await clic([...dialogo()!.querySelectorAll("button")].find((b) => txt(b) === "Guardar"), "Guardar");
    await esperar(() => envoltura.length > 1 && !dialogo());
    hot = (envoltura[1].p_hoteles as Hot[])[0];
    assert.deepEqual([hot.base[0].neto_doble, hot.base[0].pvp_proveedor_doble, hot.noches[0].pvp_proveedor_doble], [650000, 1000000, 125000]);
  });
});
