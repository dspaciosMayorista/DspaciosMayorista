import { BadgePercent } from "lucide-react";
import { formatMoneda, formatMonedaDocumento } from "@/lib/utils";
import { ETIQUETA_MODO_B2B, ETIQUETA_ORIGEN_PCT, type PlanB2BCotizacion } from "@/lib/cotizacion/asistidaB2B";

/** Lo que muestra el panel: el plan congelado completo, o (vista previa) solo los términos que el servidor liquida antes de generar. */
export type ServiciosTerminos = { venta: number; ganancia: number; participacion: number; pct: number; comision_programa: number };
export type TerminosVisibles = Pick<PlanB2BCotizacion, "aliado_nombre" | "tipo_asesor" | "modo_compra" | "moneda" | "pvp" | "impuesto" | "base" | "pct" | "pct_origen" | "comision" | "total_exigible"> & { origen?: PlanB2BCotizacion["origen"]; recobro?: PlanB2BCotizacion["recobro"] } & { asistido_por?: PlanB2BCotizacion["asistido_por"] } & { /** Programas con servicios adicionales: ganancia de los servicios y la participación del aliado en ella (otra base que la comisión del programa). */ servicios?: ServiciosTerminos } & { /** Programas, matriz «Precio de venta del proveedor»: `impuesto` es el monto NO comisionable de todos los pasajeros y así se rotula. */ etiqueta_impuesto?: string };

// #102 — Términos de una venta B2B ASISTIDA, CONGELADOS en la cotización. Es una vista INTERNA (personal autorizado): muestra
// comisión y base, así que NO se usa en ningún documento que vea el comprador (esos usan solo el total exigible en NETO).
// Sin hooks ni acciones: sirve igual en el resultado del checkout y en la ficha de la cotización.
const ROL_ETIQUETA: Record<string, string> = {
  superadmin: "Superadmin", gerencia: "Gerencia", administracion: "Administración", operaciones: "Operaciones", venta: "Venta",
};

function Fila({ etiqueta, valor, destacado = false, testid }: { etiqueta: string; valor: string; destacado?: boolean; testid?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 text-sm ${destacado ? "border-t border-gray-200 pt-2 font-semibold text-gray-900" : "text-gray-600"}`}>
      <dt>{etiqueta}</dt>
      <dd className="text-right tabular-nums" data-testid={testid}>{valor}</dd>
    </div>
  );
}

/** `etiquetaPct`: Programas calcula el % efectivo (proveedor × participación), no el propio del aliado; ese caso pasa su propia etiqueta. */
export function TerminosB2BAsistido({ plan, previa = false, etiquetaPct }: { plan: TerminosVisibles; previa?: boolean; etiquetaPct?: string }) {
  // USD con centavos (p. ej. participación de 7,50) se muestra EXACTA: `formatMoneda` redondea el USD al dólar entero y diría 108 donde se liquidan 107,50. Los importes enteros se muestran como siempre.
  const m = (n: number) => (String(plan.moneda).toUpperCase() === "USD" && !Number.isInteger(n) ? formatMonedaDocumento(n, plan.moneda) : formatMoneda(n, plan.moneda));
  const neta = plan.modo_compra === "neta";
  const pctTexto = `${(plan.pct * 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
  const directo = plan.origen === "aliado_directo";
  // #14-A: con recobro se muestra su liquidación (solo uso interno). `plan.pvp` ya lo incluye; `comision` = ordinaria + participación.
  const rec = plan.recobro && plan.recobro.total > 0 ? plan.recobro : null;
  const participacion = rec?.participacion ?? 0;
  const pctPart = rec && rec.total > 0 ? Math.round((participacion / rec.total) * 10000) / 100 : 0;
  // #461 (dic-2026, pedido del dueño): con servicios de Programa — y SIN recobro, que es de otro flujo (cotización dinámica del carrito) — la explicación se agrupa en PRECIO / TU
  // COMISIÓN / LIQUIDACIÓN para que se entienda de un vistazo, en vez de una sola lista plana. Son EXACTAMENTE los mismos campos e idéntica aritmética de siempre, solo reordenados; las
  // bases/porcentaje/ganancia quedan en un detalle técnico colapsado. El resto de usos de este componente compartido (carrito con recobro, o sin servicios) conserva la tabla plana de siempre.
  const serv = plan.servicios;
  const agrupadoServicios = !!serv && !rec;
  const servicios = serv!; // solo se lee dentro de `agrupadoServicios`
  const importePrograma = agrupadoServicios ? Math.round((plan.pvp - servicios.venta) * 100) / 100 : 0;
  const pctParticipacionServiciosTexto = agrupadoServicios ? `${(servicios.pct * 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %` : "";
  const bloqueTecnico = (
    <details className="mt-3 text-xs text-gray-500" data-testid="b2b-detalle-tecnico">
      <summary className="cursor-pointer select-none font-medium text-gray-600">Ver bases, porcentaje y detalle técnico</summary>
      <div className="mt-2 space-y-0.5">
        <Fila etiqueta="Aliado" valor={`${plan.aliado_nombre} · ${plan.tipo_asesor === "agencia" ? "Agencia" : "Freelance"}`} testid="b2b-aliado" />
        <Fila etiqueta="Modalidad" valor={ETIQUETA_MODO_B2B[plan.modo_compra]} testid="b2b-modalidad" />
        <Fila etiqueta={plan.etiqueta_impuesto ?? "Impuesto no comisionable"} valor={m(plan.impuesto)} testid="b2b-impuesto" />
        <Fila etiqueta="Base comisionable" valor={m(plan.base)} testid="b2b-base" />
        <Fila etiqueta={etiquetaPct ?? ETIQUETA_ORIGEN_PCT[plan.pct_origen]} valor={pctTexto} testid="b2b-pct" />
        {/* #461 (corrección Codex, dic-2026, item 4): la ganancia real descuenta el fee bancario — `ganancia: r2(pvp - costo - feeBancario)` en `lib/programas/serviciosAdicionales461.ts` — la etiqueta decía "venta − costo" y omitía el fee. */}
        {agrupadoServicios && <Fila etiqueta="Ganancia de los servicios adicionales (venta − costo − fee bancario)" valor={m(servicios.ganancia)} testid="b2b-ganancia-servicios" />}
      </div>
    </details>
  );
  return (
    <section className="rounded-xl border border-sky-200 bg-sky-50/60 p-4" data-testid={previa ? "terminos-b2b-previa" : "terminos-b2b-asistido"} aria-label={directo ? "Venta B2B del aliado" : "Venta B2B asistida"}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800">
        <BadgePercent className="h-4 w-4" aria-hidden style={{ color: "var(--brand-primary)" }} />
        {directo ? "Venta B2B del aliado" : "Venta B2B asistida"}
      </h3>
      <p className="mt-1 text-xs text-gray-500">
        {previa
          ? "Vista previa calculada por el servidor con el mismo cálculo de la cotización. Al generar se vuelve a validar y se congelan los términos vigentes en ese momento."
          : "Términos congelados al cotizar. Si el precio, el impuesto, el aliado o su porcentaje cambian antes de contratar, la conversión se rechaza y hay que generar una cotización nueva."}
        {" "}Solo uso interno: el documento del comprador no muestra la comisión.
      </p>
      {agrupadoServicios ? (
        <dl className="mt-3">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Precio</p>
          <Fila etiqueta="Programa" valor={m(importePrograma)} testid="b2b-precio-programa" />
          <Fila etiqueta="Servicios adicionales" valor={m(servicios.venta)} testid="b2b-venta-servicios" />
          <Fila etiqueta="Total precio de venta (PVP)" valor={m(plan.pvp)} destacado testid="b2b-pvp" />

          <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Tu comisión</p>
          <Fila etiqueta="Comisión del programa" valor={m(servicios.comision_programa)} testid="b2b-comision-programa" />
          <Fila etiqueta={`Participación en la ganancia de los servicios (${pctParticipacionServiciosTexto})`} valor={m(servicios.participacion)} testid="b2b-participacion-servicios" />
          <Fila etiqueta="Total de tu comisión" valor={m(plan.comision)} destacado testid="b2b-comision" />

          <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Liquidación</p>
          {neta ? (
            <>
              <Fila etiqueta="Comisión: descontada del precio" valor={`−${m(plan.comision)}`} testid="b2b-liquidacion-comision" />
              <Fila etiqueta="Total exigible (NETO)" valor={m(plan.total_exigible)} destacado testid="b2b-total-exigible" />
            </>
          ) : (
            <>
              <Fila etiqueta="Comisión: pendiente de liquidar" valor={m(plan.comision)} testid="b2b-liquidacion-comision" />
              <Fila etiqueta="Total a pagar (PVP)" valor={m(plan.total_exigible)} destacado testid="b2b-total-exigible" />
            </>
          )}
          {bloqueTecnico}
        </dl>
      ) : (
        <dl className="mt-3">
          <Fila etiqueta="Aliado" valor={`${plan.aliado_nombre} · ${plan.tipo_asesor === "agencia" ? "Agencia" : "Freelance"}`} testid="b2b-aliado" />
          <Fila etiqueta="Modalidad" valor={ETIQUETA_MODO_B2B[plan.modo_compra]} testid="b2b-modalidad" />
          <Fila etiqueta={rec ? "PVP (con el recobro dentro de la tarifa de adulto)" : "PVP"} valor={m(plan.pvp)} testid="b2b-pvp" />
          <Fila etiqueta={plan.etiqueta_impuesto ?? "Impuesto no comisionable"} valor={m(plan.impuesto)} testid="b2b-impuesto" />
          <Fila etiqueta="Base comisionable" valor={m(plan.base)} testid="b2b-base" />
          <Fila etiqueta={etiquetaPct ?? ETIQUETA_ORIGEN_PCT[plan.pct_origen]} valor={pctTexto} testid="b2b-pct" />
          {rec && <Fila etiqueta="Recobro incluido" valor={m(rec.total)} testid="b2b-recobro" />}
          {rec && (
            <Fila
              etiqueta={participacion > 0
                ? `Participación del aliado en el recobro (${pctPart.toLocaleString("es-CO", { maximumFractionDigits: 2 })} % · ${rec.origen_participacion === "parametro" ? "definida por el sistema" : "indicada por el personal"})`
                : "Participación del aliado en el recobro (sin distribución: el recobro entra a la base comisionable)"}
              valor={m(participacion)} testid="b2b-recobro-participacion" />
          )}
          {/* La parte que conserva la empresa es lectura del PERSONAL (liquidación interna, ya registrada en el contrato); el aliado ve su liquidación y su participación, no el margen de la empresa. */}
          {rec && !directo && <Fila etiqueta="Del recobro, para la empresa" valor={m(Math.max(rec.total - participacion, 0))} testid="b2b-recobro-empresa" />}
          {rec && <Fila etiqueta="Comisión ordinaria" valor={m(Math.max(plan.comision - participacion, 0))} testid="b2b-comision-ordinaria" />}
          <Fila
            etiqueta={(neta ? "Comisión (descontada del precio)" : "Comisión (pendiente de liquidar)") + (rec ? " · ordinaria + participación" : "")}
            valor={neta ? `−${m(plan.comision)}` : m(plan.comision)}
            testid="b2b-comision"
          />
          <Fila etiqueta={neta ? "Total exigible (NETO)" : "Total exigible (PVP)"} valor={m(plan.total_exigible)} destacado testid="b2b-total-exigible" />
        </dl>
      )}
      {plan.asistido_por && (
        <p className="mt-2 text-[11px] text-gray-400">
          Asistida por {plan.asistido_por.email ?? "personal interno"} ({ROL_ETIQUETA[plan.asistido_por.rol] ?? plan.asistido_por.rol}); el beneficiario es el aliado.
        </p>
      )}
    </section>
  );
}
