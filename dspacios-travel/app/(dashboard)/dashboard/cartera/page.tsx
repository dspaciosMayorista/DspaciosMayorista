import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant.server";
import { cobroDeVenta } from "@/lib/finanzas/cobro";
import { identidadDe } from "@/lib/contrato/identidad";
import { CarteraList, type CarteraRow } from "./CarteraList";
import { leerTodoConConteo, PAGINA_FILAS, type PaginaConConteo } from "@/lib/auth/fichaComisionManual";
import { soportesAceptables, type SoporteCandidato } from "@/lib/soportes/aceptar";

export const dynamic = "force-dynamic";

const ROLES_CONTABLES = ["superadmin", "gerencia", "administracion", "operaciones"];

export default async function CarteraPage() {
  const sb = await createClient();

  // Acceso restringido a roles contables (igual que la RLS de abonos).
  const {
    data: { user },
  } = await sb.auth.getUser();
  const { data: perfil } = user
    ? await sb.from("usuarios").select("rol").eq("id", user.id).single()
    : { data: null };
  if (!ROLES_CONTABLES.includes(perfil?.rol ?? "")) {
    return (
      <div className="mx-auto max-w-5xl p-4 md:p-8">
        <h1 className="text-2xl font-semibold text-gray-900">Cartera</h1>
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No tienes permisos para ver la cartera. Solicítalo a un administrador.
        </p>
      </div>
    );
  }

  const tenant = await getTenant();
  const [{ data: ventas }, { data: abonos }, { data: formasPagoRows }] = await Promise.all([
    sb
      .from("ventas")
      .select("numero_contrato, contrato_uid, cliente, destino, precio_venta, estado, fecha_salida, moneda, moneda_cobro, trm_cobro, total_cobro, created_at")
      .eq("tenant", tenant)
      .order("created_at", { ascending: false }),
    sb
      .from("abonos")
      .select("id, numero_contrato, fecha_abono, valor_abono, forma_pago, referencia, trm, monto_cop")
      .order("fecha_abono", { ascending: true }),
    sb.from("formas_pago").select("nombre").eq("activo", true).order("orden"),
  ]);

  // Agrupa abonos por contrato.
  const abonosPorContrato = new Map<string, CarteraRow["abonos"]>();
  for (const a of abonos ?? []) {
    const arr = abonosPorContrato.get(a.numero_contrato) ?? [];
    arr.push({
      id: a.id,
      fecha_abono: a.fecha_abono,
      valor_abono: a.valor_abono ?? 0,
      forma_pago: a.forma_pago,
      referencia: a.referencia,
      trm: a.trm,
      monto_cop: a.monto_cop,
    });
    abonosPorContrato.set(a.numero_contrato, arr);
  }

  // 354: soportes del aliado que el equipo puede aceptar al registrar un abono (vigentes y sin abono). Con la sesión de quien mira: la RLS de la tabla (281) decide qué ve;
  // si no se pueden leer TODOS, no se ofrece ninguno (nunca una lista parcial) y el abono se registra como siempre.
  const soportes = await leerTodoConConteo<SoporteCandidato & { numero_contrato: string }>(
    (d, h) => sb.from("contrato_soportes_pago").select("id, numero_contrato, nombre_original, subido_en, vigente, motivo_retiro, abono_id, archivado_en", { count: "exact" })
      .eq("tenant", tenant).eq("vigente", true).is("abono_id", null).is("archivado_en", null).order("id", { ascending: true }).range(d, h) as unknown as PromiseLike<PaginaConConteo<SoporteCandidato & { numero_contrato: string }>>,
    PAGINA_FILAS,
  );
  const aceptablesPor = new Map<string, ReturnType<typeof soportesAceptables>>();
  if (soportes.completa) for (const s of soportes.filas) aceptablesPor.set(s.numero_contrato, [...(aceptablesPor.get(s.numero_contrato) ?? []), ...soportesAceptables([s])]);


  const rows: CarteraRow[] = (ventas ?? []).map((v) => {
    const ab = abonosPorContrato.get(v.numero_contrato) ?? [];
    const pagado = ab.reduce((s, x) => s + (x.valor_abono ?? 0), 0);
    // 235 (#90 F): la cartera se lleva en la MONEDA DE COBRO (la de la oferta salvo conversión elegida al contratar). Las filas se agrupan por esa moneda.
    const cobro = cobroDeVenta(v);
    const saldo = Math.max(cobro.total - pagado, 0);
    return {
      numero_contrato: v.numero_contrato,
      identidad: identidadDe(v.numero_contrato, v.contrato_uid),
      cliente: v.cliente,
      destino: v.destino,
      precio_venta: cobro.total,
      estado: v.estado,
      fecha_salida: v.fecha_salida,
      moneda: cobro.moneda,
      pagado,
      saldo,
      soportesAceptables: aceptablesPor.get(v.numero_contrato) ?? [],
      abonos: ab,
    };
  });

  const formasPago = (formasPagoRows ?? []).map((f) => f.nombre);

  return (
    <div className="mx-auto max-w-6xl p-4 md:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Cartera — por cobrar</h1>
        <p className="mt-1 text-sm text-gray-500">
          Saldos a recaudar por contrato. Registra abonos y consulta el estado de cuenta sin
          entrar a cada contrato.
        </p>
      </div>
      <CarteraList rows={rows} formasPago={formasPago} />
    </div>
  );
}
