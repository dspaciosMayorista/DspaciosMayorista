import { PortalShell, Titulo, Aviso } from "@/components/portal/PortalShell";
import { BotonTarifario } from "@/components/portal/BotonTarifario";
import { PortalGate } from "@/components/portal/PortalGate";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolverContextoPortal } from "@/lib/portal/b2bPortalServidor";
import { cargarComisionProgramaPortal } from "@/lib/portal/comisionProgramaPortal";
import { formatMonedaDocumento } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PREFIJO_HAB = "hab_";

/**
 * Vista previa de la comisión B2B de un programa (#355), ANTES de comprar.
 * Solo lectura — el aliado no reserva aquí (eso sigue siendo del personal
 * interno, `reservarPrograma`); esta página solo muestra el número para que
 * lo vea con su propia sesión, algo que `/dashboard/reservar/programa/[id]`
 * nunca permite (gateado a `ROLES_INTERNOS` en `proxy.ts`/`lib/constants.ts`
 * — un aliado que entra ahí termina en `/portal/b2b`, nunca ve ese formulario).
 *
 * Elige SALIDA (o CATEGORÍA, #461/migración 360 — matriz en modalidad
 * 'pvp_proveedor') + cuántas HABITACIONES por acomodación (mismo patrón de
 * "reservar por habitaciones" que ya usa `ProgramaReservaForm.tsx`) porque la
 * base del proveedor es POR PERSONA y puede variar de una opción a otra —
 * mostrar un número "por unidad" aislado, sin la ocupación real, daría una
 * comisión distinta a la que de verdad se registra al reservar esa
 * combinación exacta. El total que se muestra aquí sale de la MISMA
 * agregación (`liquidarSeleccion`/`baseComisionableProveedor`) que usa la
 * reserva real — nunca puede divergir por una suma o un redondeo distintos.
 */
export default async function PortalComisionPrograma({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await resolverContextoPortal();
  if (ctx.estado !== "ok") return <PortalGate ctx={ctx} />;
  const { id } = await params;
  const sp = await searchParams;
  const programaId = Number(id);
  const salidaId = sp.salida ? Number(Array.isArray(sp.salida) ? sp.salida[0] : sp.salida) : null;
  const categoriaId = sp.categoria ? Number(Array.isArray(sp.categoria) ? sp.categoria[0] : sp.categoria) : null;

  // Habitaciones pedidas: cualquier parámetro `hab_<acomodacion>` con un entero > 0.
  const habitacionesPedidas: Record<string, number> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (!k.startsWith(PREFIJO_HAB)) continue;
    const acom = k.slice(PREFIJO_HAB.length);
    const n = Number(Array.isArray(v) ? v[0] : v);
    if (Number.isFinite(n) && n > 0) habitacionesPedidas[acom] = Math.trunc(n);
  }
  const huboSeleccion = Object.keys(habitacionesPedidas).length > 0;

  // #461 (corrección Codex, dic-2026, item 4): resultado discriminado — ya no se conflan "no existe/no publicado", "estructura no soportada" y "falló
  // la lectura" bajo un mismo `null`; cada causa muestra su propio mensaje, y un fallo técnico real nunca se presenta como si el dato no existiera.
  const resultado: Awaited<ReturnType<typeof cargarComisionProgramaPortal>> = Number.isInteger(programaId) && programaId > 0
    ? await cargarComisionProgramaPortal(createAdminClient(), programaId, {
        salidaId: Number.isInteger(salidaId) ? salidaId : null,
        categoriaId: Number.isInteger(categoriaId) ? categoriaId : null,
        habitaciones: huboSeleccion ? habitacionesPedidas : null,
      })
    : { estado: "no_disponible" };
  const info = resultado.estado === "ok" ? resultado.info : null;

  return (
    <PortalShell nombre={ctx.nombre} rol={ctx.rol} cta={<BotonTarifario />}>
      <Titulo>Comisión del programa</Titulo>
      <p className="mb-3">
        <a href={`/portal/b2b/programas/${id}/cotizar`} className="inline-block rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: "var(--brand-primary)" }} data-testid="enlace-cotizar-portal">
          Cotizar este programa para un cliente →
        </a>
      </p>
      {resultado.estado === "estructura_no_soportada" ? (
        <Aviso>Esta vista previa de comisión todavía no está disponible para la modalidad de precio de este programa. Puedes cotizarlo igual: tu comisión se calcula automáticamente al generar la cotización.</Aviso>
      ) : resultado.estado === "error_lectura" ? (
        <Aviso>No se pudo cargar la información de este programa en este momento. Intenta de nuevo en unos minutos; si el problema persiste, cotízalo igual desde &quot;Cotizar este programa para un cliente&quot; (tu comisión se calcula automáticamente al generar la cotización).</Aviso>
      ) : !info ? (
        <Aviso>No hay comisión B2B configurada para este programa por ahora.</Aviso>
      ) : (
        <div>
          <p>{info.nombre}</p>
          {!info.acomodaciones.length ? (
            <Aviso>
              {info.modo === "categoria"
                ? "Este programa no tiene tarifas de proveedor cargadas en su matriz por ahora."
                : "Este programa no tiene tarifas de salida cargadas por ahora."}
            </Aviso>
          ) : (
            <form method="get" style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end", margin: "12px 0" }}>
              {info.modo === "categoria" ? (
                info.categorias.length > 1 ? (
                  <label>
                    Categoría
                    <br />
                    <select name="categoria" defaultValue={info.categoriaId ?? undefined}>
                      {info.categorias.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre ?? `Categoría #${c.id}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <input type="hidden" name="categoria" value={info.categoriaId ?? ""} />
                )
              ) : info.salidas.length > 1 ? (
                <label>
                  Salida
                  <br />
                  <select name="salida" defaultValue={info.salidaId ?? undefined}>
                    {info.salidas.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.etiqueta ?? `Salida #${s.id}`}
                        {s.noches != null ? ` · ${s.noches} noches` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <input type="hidden" name="salida" value={info.salidaId ?? ""} />
              )}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                {info.acomodaciones.map((a) => (
                  <label key={a.acomodacion} style={{ display: "block" }}>
                    {a.label}
                    <br />
                    <input
                      type="number"
                      min={0}
                      step={1}
                      name={`${PREFIJO_HAB}${a.acomodacion}`}
                      defaultValue={info.habitaciones[a.acomodacion] ?? 0}
                      style={{ width: 64 }}
                    />
                  </label>
                ))}
              </div>
              <button type="submit">Ver comisión</button>
            </form>
          )}
          {info.acomodaciones.length > 0 && info.errorSeleccion ? (
            <Aviso>{info.errorSeleccion}</Aviso>
          ) : info.acomodaciones.length > 0 && !info.comision && info.motivoSinComision === "cero_explicito" ? (
            <Aviso>Este programa no paga comisión al aliado para esta selección (0% configurado).</Aviso>
          ) : info.acomodaciones.length > 0 && !info.comision ? (
            <Aviso>
              {info.modo === "categoria"
                ? "No hay comisión B2B configurada para esta categoría/acomodación por ahora."
                : "No hay comisión B2B configurada para esta salida/acomodación por ahora."}
            </Aviso>
          ) : info.comision ? (
            <div>
              <p>
                Tu comisión total por este programa, para {info.totalPax} pasajero{info.totalPax === 1 ? "" : "s"}, es de{" "}
                <strong>{formatMonedaDocumento(info.comision.importe, info.moneda)}</strong>
              </p>
              {info.comisionPorPersona ? (
                <p style={{ fontSize: 13, color: "#666" }}>
                  ({formatMonedaDocumento(info.comisionPorPersona.importe, info.moneda)} por persona)
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </PortalShell>
  );
}
