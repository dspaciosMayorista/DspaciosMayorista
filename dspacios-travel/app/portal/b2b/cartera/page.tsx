import Link from "next/link";
import { PortalShell, Titulo, Aviso, SubPestanas, TablaScroll, Vacio } from "@/components/portal/PortalShell";
import { BotonTarifario } from "@/components/portal/BotonTarifario";
import { PortalGate } from "@/components/portal/PortalGate";
import { AvisoHistoricoIncompleto } from "@/components/portal/AvisoHistoricoIncompleto";
import { formatMoneda, formatFechaLarga } from "@/lib/utils";
import { numeroVisible } from "@/lib/tenant";
import { resolverContextoPortal, cargarConjuntoPortal, linkPagoPortal } from "@/lib/portal/b2bPortalServidor";
import { carteraDe, partirCartera } from "@/lib/portal/b2bPortal";
import { SoportesPago, type ContratoSoportes } from "@/components/portal/SoportesPago";
import { soportesVigentes, soportesRechazadosPendientes, avisosRechazoPortal } from "@/lib/soportes/servidor";
import { identidadDe } from "@/lib/contrato/identidad";
import { maxBytesSoporte, formatoMaximo } from "@/lib/soportes/archivo";

export const dynamic = "force-dynamic";

export default async function PortalCartera({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return <PortalGate ctx={ctx} />;
  const { vista } = await searchParams;
  const actual = vista === "pagos" ? "pagos" : vista === "soportes" ? "soportes" : "saldo";

  const [conjunto, linkPago] = await Promise.all([cargarConjuntoPortal(ctx, { abonos: true }), linkPagoPortal()]);
  const cartera = carteraDe(conjunto.ventas, conjunto.abonos);
  const { conSaldo, pagos } = partirCartera(cartera, conjunto.abonos);
  const porContrato = new Map(cartera.map((f) => [f.numero_contrato, f]));
  const abonosOrdenados = [...conjunto.abonos].sort((a, b) => String(b.fecha_abono ?? "").localeCompare(String(a.fecha_abono ?? "")) || b.id - a.id);

  // Soportes de pago (#86): solo contratos PROPIOS (participar por comisión no es propiedad) y solo se leen al abrir esa pestaña.
  let contratosSoportes: ContratoSoportes[] = [];
  let soportesCompletos = true;
  const maxSoporte = maxBytesSoporte(process.env.SOPORTES_MAX_BYTES);
  if (actual === "soportes") {
    const propios = conjunto.ventas.filter((v) => v.relacion === "propio");
    // contrato_uid viene en la MISMA consulta que trajo los contratos, abonos y saldos de esta pantalla (cargarConjuntoPortal), no de una consulta posterior por número.
    const s = await soportesVigentes(propios.map((v) => v.numero_contrato));
    const rech = await soportesRechazadosPendientes(propios.map((v) => v.numero_contrato)); // S339-02: rechazados sin corrección = lo que el aliado debe corregir
    // 354: avisos DURADEROS — se leen aparte de `rech` porque siguen disponibles aunque el aliado ya haya eliminado el
    // soporte original. Se piden por la IDENTIDAD del aliado (ver avisosRechazoPortal), nunca por `numero_contrato`:
    // emparejar después por `contrato_uid` (no por el número, que se puede reutilizar #75/287) con el contrato vigente.
    const avisos = await avisosRechazoPortal(ctx);
    soportesCompletos = s.completa && rech.completa && avisos.completa;
    const abonosPor = new Map<string, number>();
    for (const a of conjunto.abonos) abonosPor.set(a.numero_contrato, (abonosPor.get(a.numero_contrato) ?? 0) + 1);
    contratosSoportes = propios
      .map((v) => {
        const uid = (v as { contrato_uid?: string | null }).contrato_uid ?? null;
        return {
          numero: v.numero_contrato, cliente: (v as { cliente?: string | null }).cliente ?? null,
          abonos: abonosPor.get(v.numero_contrato) ?? 0, soportes: s.filas.filter((x) => x.numero_contrato === v.numero_contrato),
          rechazados: rech.filas.filter((x) => x.numero_contrato === v.numero_contrato).map((x) => ({ id: x.id, nombre_original: x.nombre_original, motivo: x.motivo, rechazado_en: x.rechazado_en })),
          avisos: avisos.filas.filter((x) => uid !== null && x.contrato_uid === uid).map((x) => ({ id: x.id, nombre_original: x.nombre_original, motivo: x.motivo, creado_en: x.creado_en })),
          identidad: identidadDe(v.numero_contrato, uid),
        };
      });
    // Un contrato SIN pagos registrados también admite un soporte (el adicional, migración 339): se listan todos los propios.
  }

  return (
    <PortalShell nombre={ctx.nombre} rol={ctx.rol} cta={<BotonTarifario />} activa="cartera" mostrarAgentes={ctx.esTitularAgencia} linkPago={linkPago}>
      <Titulo apoyo={<>Valor, pagos y saldo de tus contratos, en la moneda de cobro de cada uno.</>}>Cartera</Titulo>
      <SubPestanas
        base="/portal/b2b/cartera" actual={actual} etiqueta="Vista de cartera"
        items={[{ id: "saldo", label: "Con saldo", cuenta: conSaldo.length }, { id: "pagos", label: "Pagos", cuenta: pagos.length }, { id: "soportes", label: "Soportes de pago" }]}
      />
      {conjunto.historicoIncompleto && <AvisoHistoricoIncompleto />}
      {!conjunto.abonosCompletos && (
        <Aviso>
          No pudimos leer todos tus pagos, así que los saldos pueden estar incompletos. Intenta más tarde.
        </Aviso>
      )}

      {actual === "soportes" ? (
        !soportesCompletos || !conjunto.abonosCompletos ? <Vacio>No pudimos leer todos tus soportes y pagos. Intenta más tarde.</Vacio>
          : <SoportesPago contratos={contratosSoportes} maximo={maxSoporte} maximoTexto={formatoMaximo(maxSoporte)} />
      ) : actual === "saldo" ? (
        conSaldo.length === 0 ? <Vacio>No tienes contratos con saldo pendiente.</Vacio> : (
          <TablaScroll etiqueta="Contratos con saldo" ancho="min-w-[860px]" apilar>
            <thead>
              <tr className="bg-gray-50 text-left text-xs uppercase text-gray-400">
                <th scope="col" className="px-3 py-2">Contrato</th><th scope="col" className="px-3 py-2">Cliente</th><th scope="col" className="px-3 py-2">Salida</th>
                <th scope="col" className="px-3 py-2 text-right">Valor</th><th scope="col" className="px-3 py-2 text-right">Abonos</th><th scope="col" className="px-3 py-2 text-right">Saldo</th>
                <th scope="col" className="px-3 py-2 text-right">Estado de cuenta</th>
              </tr>
            </thead>
            <tbody>
              {conSaldo.map((f) => (
                <tr key={f.numero_contrato} className="border-t border-gray-50">
                  <th scope="row" className="px-3 py-2 text-left font-mono font-semibold text-[#1D7C9A]">{numeroVisible(f.numero_contrato)}</th>
                  <td data-label="Cliente" className="px-3 py-2 text-gray-700">{f.cliente ?? "—"}</td>
                  <td data-label="Salida" className="px-3 py-2 text-xs text-gray-500">{formatFechaLarga(f.fecha_salida)}</td>
                  <td data-label="Valor" className="px-3 py-2 text-right tabular-nums">{formatMoneda(f.valor, f.moneda)}</td>
                  <td data-label="Abonos" className="px-3 py-2 text-right tabular-nums">{formatMoneda(f.pagado, f.moneda)}</td>
                  <td data-label="Saldo" className="px-3 py-2 text-right tabular-nums font-medium" style={{ color: "#C0392B" }}>{formatMoneda(f.saldo, f.moneda)}</td>
                  <td data-label="Estado de cuenta" className="px-3 py-2 text-right">
                    <Link href={`/estado-cuenta/${encodeURIComponent(f.numero_contrato)}`} target="_blank" className="text-xs font-medium hover:underline" style={{ color: "var(--brand-primary)" }}>Ver</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </TablaScroll>
        )
      ) : abonosOrdenados.length === 0 ? (
        <Vacio>Aún no hay pagos registrados en tus contratos.</Vacio>
      ) : (
        <TablaScroll etiqueta="Historial de pagos" ancho="min-w-[760px]" apilar>
          <thead>
            <tr className="bg-gray-50 text-left text-xs uppercase text-gray-400">
              <th scope="col" className="px-3 py-2">Fecha</th><th scope="col" className="px-3 py-2">Contrato</th><th scope="col" className="px-3 py-2">Forma de pago</th>
              <th scope="col" className="px-3 py-2 text-right">Valor</th><th scope="col" className="px-3 py-2 text-right">Saldo del contrato</th><th scope="col" className="px-3 py-2 text-right">Recibo</th>
            </tr>
          </thead>
          <tbody>
            {abonosOrdenados.map((a) => {
              const f = porContrato.get(a.numero_contrato);
              if (!f) return null;
              return (
                <tr key={a.id} className="border-t border-gray-50">
                  <td data-label="Fecha" className="px-3 py-2 text-xs text-gray-500">{formatFechaLarga(a.fecha_abono)}</td>
                  <th scope="row" className="px-3 py-2 text-left font-mono font-semibold text-[#1D7C9A]">{numeroVisible(a.numero_contrato)}</th>
                  <td data-label="Forma de pago" className="px-3 py-2 text-xs text-gray-600">{a.forma_pago ?? "—"}</td>
                  <td data-label="Valor" className="px-3 py-2 text-right tabular-nums">{formatMoneda(Number(a.valor_abono ?? 0), f.moneda)}</td>
                  <td data-label="Saldo del contrato" className="px-3 py-2 text-right tabular-nums text-gray-500">{formatMoneda(f.saldo, f.moneda)}</td>
                  <td data-label="Recibo" className="px-3 py-2 text-right">
                    <Link href={`/recibo/${a.id}`} target="_blank" className="text-xs font-medium hover:underline" style={{ color: "var(--brand-primary)" }}>Recibo</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TablaScroll>
      )}
    </PortalShell>
  );
}
