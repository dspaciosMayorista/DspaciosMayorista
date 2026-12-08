import { evaluarSeleccionDin } from "./checkout/dinamico/actions";
import { createClient } from "@/lib/supabase/server";
import { TarifarioPublic } from "./TarifarioPublic";
import { CartDrawer } from "./CartDrawer";
import { hayProgramasPublicados } from "@/lib/programas";
import { hayDinamicosVigentes } from "@/lib/paqueteDinamico/cargarPublico";
import { Logo } from "@/components/Logo";
import { hayFilasResumen, MSG_ERROR_CARGAR_TARIFARIO } from "@/lib/tarifario/resumen";
import { cargarHotelesBajoSolicitud } from "@/lib/tarifario/datosSolicitud";
import { cargarTextosCategoria } from "@/lib/tarifario/textosCategoria";
import { cargarHotelesBernaloDescubiertos, cargarInfoHotelesBernalo, cargarDescripcionPaquetesBernalo, cargarPrioridadesRecomendadosBernalo } from "@/lib/tarifario/datosBernalo";
import { orquestarCargaPublica } from "@/lib/tarifario/orquestacion";
import {
  generarFlujoId, registrarEtapa, registrarDatoPagina, registrarErrorTecnico,
  siguienteInvocacionProceso, medirPayloadSiHabilitado, textoEstimacionPayload, iniciarCronometro,
} from "@/lib/observabilidad/medicion";

// Alcance/invalidación de este caché (verificado con el build, no solo
// leído del código): esta página llama `sb.auth.getUser()` sin condición —
// una API "dinámica" (lee cookies) que en Next.js App Router fuerza el
// renderizado dinámico por-request de TODO el segmento. Cuando eso ocurre,
// `export const revalidate` deja de aplicar (no hay caché de ruta completa
// que revalidar: nunca llega a cachearse en primer lugar). Se deja tal cual
// (sin tocarla ni quitarla) — no forma parte de lo que esta ronda ataca.
export const revalidate = 120; // revalida cada 2 min (hoy sin efecto — ver nota arriba)

const FLUJO = "pagina_tarifario_publico";

// El mensaje público FIJO vive en `lib/tarifario/resumen.ts`
// (`MSG_ERROR_CARGAR_TARIFARIO`) — una sola fuente. Ya no se usa para
// abortar ESTA página (el catálogo de Paquetes es carga diferida y su
// propio error se muestra DENTRO de la pestaña, igual que Porción
// terrestre/Receptivos — ver app/tarifario/TarifarioPublic.tsx); sigue
// siendo el mensaje que usa app/tarifario/cargaDiferidaActions.ts si esa
// carga diferida falla.
void MSG_ERROR_CARGAR_TARIFARIO;

// ⚠️ Primera pantalla /tarifario B2C — carga por pestaña, SEGUNDA ronda:
// esta página ya NO espera NINGÚN módulo de `tarifario_resumen` — ni
// siquiera "Paquetes" (bloqueo+dinamico). Lo único que esta página trae de
// ese universo son SONDAS BARATAS de existencia (`hayFilasResumen`,
// `head:true`/`count:"exact"`, nunca el catálogo) para: (a) decidir el
// botón de una pestaña (Programas/Dinámicos) y (b) la guarda "Tarifario en
// preparación" — nunca para pintar una tarjeta. El encabezado y el
// buscador (dentro de `TarifarioPublic`) se montan de inmediato con la
// sesión + Bernalo/solicitud ya resueltos; `TarifarioPublic` pide "Paquetes"
// al cliente apenas monta (mismo mecanismo que ya usan Porción terrestre/
// Receptivos/Programas/Dinámicos, solo que Paquetes se pide DE INMEDIATO en
// vez de esperar un clic — ver `paquetesDiferidos` en TarifarioPublic.tsx).
//
// Bernalo (`cargarHotelesBernaloDescubiertos` + su enriquecimiento propio)
// sigue eager: sus hoteles aparecen DENTRO de la pestaña Paquetes, pero su
// descubrimiento es una fuente PARALELA e independiente de
// `tarifario_resumen` (regla 6 del encargo original) — nunca necesitó la
// consulta de Paquetes para resolverse, así que seguir cargándolo eager no
// retrasa nada. Su enriquecimiento (fotos/info/descripción/prioridades) ya
// NO se fusiona acá con nada "persona" (esa parte ahora es carga diferida,
// sin datos todavía) — se pasa TAL CUAL a `TarifarioPublic`, que la fusiona
// con lo que cada módulo diferido va trayendo (mismo mecanismo que ya fusiona
// Porción terrestre/Receptivos entre sí).
export default async function TarifarioPublicoPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  const sp = (await searchParams) ?? {};
  const flujoId = generarFlujoId();
  const invocacion = siguienteInvocacionProceso(FLUJO);
  const _cronoPrep = iniciarCronometro();

  const sb = await createClient();

  const _cronoTotal = iniciarCronometro();
  // Fase 3E Bernalo — fuente PARALELA e independiente (regla 6 del encargo):
  // nunca pasa por `orquestarCargaPublica`/`tarifario_resultado`. Best-effort
  // (igual que `configSitio`/las sondas): un fallo aquí nunca bloquea ni
  // rompe el tarifario público — la sección Bernalo simplemente queda vacía.
  const [resultadoCarga, resultadoBernalo, resultadoSolicitud, hayProgramas, hayDinamicos, hayPorcionTerrestre, hayServicios] = await Promise.all([
    orquestarCargaPublica({
    resolverSesion: async () => {
      // Detectar sesión (badge de agencia + permiso de reservar). Ambas
      // consultas revisan `error`, no solo `data` — un fallo técnico real
      // degrada al mismo default seguro que "sin sesión" (nunca otorga
      // permisos de más), pero queda reflejado como resultado=error.
      const _cronoAuth = iniciarCronometro();
      const { data: { user }, error: authError } = await sb.auth.getUser();
      let esAgencia = false;
      let puedeReservar = false;
      let huboError = false;
      if (authError) {
        huboError = true;
        registrarErrorTecnico(FLUJO, flujoId, "autenticacion_perfil", "error_auth_getUser", authError);
      } else if (user) {
        const { data: perfil, error: perfilError } = await sb.from("usuarios").select("rol").eq("id", user.id).single();
        if (perfilError) {
          huboError = true;
          registrarErrorTecnico(FLUJO, flujoId, "autenticacion_perfil", "error_consulta_perfil", perfilError);
        } else {
          esAgencia = !!perfil && ["agencia", "freelance", "superadmin", "operaciones", "gerencia", "administracion"].includes(perfil.rol);
          puedeReservar = !!perfil && ["superadmin", "operaciones", "gerencia", "administracion", "venta", "agencia", "freelance"].includes(perfil.rol);
        }
      }
      const ms = _cronoAuth();
      registrarEtapa(FLUJO, flujoId, "autenticacion_perfil", ms, huboError ? "error" : "ok");
      return { user, esAgencia, puedeReservar, huboError, ms };
    },
    // ⚠️ Esta ronda: "Paquetes" (bloqueo+dinamico) ya NO se trae completo
    // acá — solo una SONDA barata, igual que Programas/Dinámicos. El
    // catálogo real lo pide `TarifarioPublic` de inmediato, al cliente.
    cargarTarifario: () => hayFilasResumen(sb, ["bloqueo", "dinamico"]).catch(() => false),
    cargarConfigSitio: async () => sb.from("config_sitio").select("video_fondo_url").eq("id", 1).maybeSingle(),
    }),
    cargarHotelesBernaloDescubiertos().catch(() => ({ ok: false as const, error: "excepcion_carga_bernalo" })),
    cargarHotelesBajoSolicitud().catch(() => ({ ok: false as const, error: "excepcion_carga_solicitud" })), // #120: hoteles bajo solicitud (sin tarifa): fuente paralela, best-effort
    hayProgramasPublicados(sb).catch(() => false),
    hayDinamicosVigentes().catch(() => false),
    hayFilasResumen(sb, ["porcion_terrestre"]).catch(() => false),
    hayFilasResumen(sb, ["servicios"]).catch(() => false),
  ]);
  const { sesion, datos: hayPaquetes, configSitio: cfgSitio } = resultadoCarga;
  if (!resultadoBernalo.ok) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_hoteles_bernalo_descubiertos", resultadoBernalo.error);
  }
  const hotelesBernalo = resultadoBernalo.ok ? resultadoBernalo.hoteles : [];
  if (!resultadoSolicitud.ok) registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_hoteles_bajo_solicitud", resultadoSolicitud.error);
  const hotelesSolicitud = resultadoSolicitud.ok ? resultadoSolicitud.hoteles : [];
  // Hallazgo confirmado (validación final): canal SEPARADO de identidad,
  // nunca derivado de `hotelesBernalo` (que en TarifarioPublic se filtra por
  // acomodación/categoría/régimen/texto antes de llegar a VistaBooking).
  // Viaja intacto hasta VistaBooking, exclusivamente para excluir tarjetas
  // persona obsoletas — ver el comentario en `datosBernalo.ts`. En fallo
  // técnico queda vacío (mismo criterio best-effort que `hotelesBernalo`).
  const hotelIdsUnidadAutoritativos = resultadoBernalo.ok ? resultadoBernalo.hotelIdsUnidadAutoritativos : [];
  const { user, esAgencia, puedeReservar } = sesion;
  registrarEtapa(
    FLUJO, flujoId, "tarifario_paquetes_config",
    Math.max(0, _cronoTotal() - sesion.ms),
    !cfgSitio.error ? "ok" : "error"
  );

  // P2 (hallazgo confirmado): las tarjetas de hoteles por unidad mostraban
  // "Sin foto" fijo y nunca leían estrellas/descripción/Adults Only/Pet
  // friendly reales. Este enriquecimiento (fotos/info/descripción/
  // prioridades/textos por categoría) es exclusivamente de Bernalo — ya NO
  // se fusiona acá con ningún dato "persona" (Paquetes/Porción terrestre/
  // Receptivos son carga diferida, sin datos todavía en este punto del
  // Server Component): `TarifarioPublic` recibe esta parte Bernalo y la
  // fusiona, ella misma, con lo que cada módulo diferido va trayendo —
  // mismo criterio de fusión (últimas claves ganan, nunca pierde
  // información) que ya usa entre Porción terrestre y Receptivos.
  const hotelIdsBernalo = [...new Set(hotelesBernalo.map((h) => h.hotelId))];
  const paqueteIdsBernaloTodos = [...new Set(hotelesBernalo.map((h) => h.paqueteId))];
  // #45 (303): textos por categoría de cada hotel — decorativo, acotado a
  // los hoteles de Bernalo (los de Paquetes/Porción/Receptivos llegan con
  // SU propia porción, calculada en cargaDiferidaActions.ts).
  const textosCategoriaPromise = cargarTextosCategoria(hotelIdsBernalo);
  const prioridadesBernaloPromise = cargarPrioridadesRecomendadosBernalo(paqueteIdsBernaloTodos);
  // ⚠️ Guarda de concurrencia (regresión ya corregida una vez): las DOS
  // cargas siguientes DEBEN lanzarse juntas en este `Promise.all` — nunca
  // `await cargarInfoHotelesBernalo(...)` seguido de un `await
  // cargarDescripcionPaquetesBernalo(...)` por separado (eso las serializa
  // de nuevo).
  const [resultadoInfoBernalo, resultadoDescripcionBernalo] = await Promise.all([
    cargarInfoHotelesBernalo(hotelIdsBernalo),
    // Ya no hay "faltantes" que calcular contra una descripción persona
    // (no existe en este punto): se pide la descripción de TODOS los
    // paqueteId de Bernalo directamente — el mismo costo que antes se
    // evitaba para el subconjunto YA cubierto por persona, pero esa
    // cobertura ahora se resuelve en el CLIENTE (TarifarioPublic), nunca
    // acá.
    cargarDescripcionPaquetesBernalo(paqueteIdsBernaloTodos),
  ]);
  const resultadoPrioridadesBernalo = await prioridadesBernaloPromise;
  if (resultadoPrioridadesBernalo.error) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_prioridades_recomendados_bernalo", resultadoPrioridadesBernalo.error);
  }
  const prioridadesRecomendados = resultadoPrioridadesBernalo.prioridades;

  // P5 (hallazgo confirmado, validación final): `cargarInfoHotelesBernalo`
  // ya NO devuelve un único `ok` para las DOS consultas (fotos/hoteles) —
  // cada una es independiente (`errorFotos`/`errorInfo`), así que un fallo
  // en `hotel_fotos` nunca borra las estrellas/Adults Only/Pet friendly que
  // sí se resolvieron bien (y viceversa).
  if (resultadoInfoBernalo.errorFotos) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_fotos_hoteles_bernalo", resultadoInfoBernalo.errorFotos);
  }
  if (resultadoInfoBernalo.errorInfo) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_info_hoteles_bernalo", resultadoInfoBernalo.errorInfo);
  }
  const fotosPorHotel = resultadoInfoBernalo.fotosPorHotel;
  const galeriaPorHotel = resultadoInfoBernalo.galeriaPorHotel;
  const infoPorHotel = resultadoInfoBernalo.infoPorHotel;
  const resultadoTextosCategoria = await textosCategoriaPromise;
  if (resultadoTextosCategoria.error) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_textos_categoria_hotel", resultadoTextosCategoria.error);
  }

  // Best-effort (mismo criterio que fotos/info arriba): un fallo acá deja
  // esos paquetes sin Incluye/No incluye — nunca toca precio ni
  // disponibilidad Bernalo, que siguen siendo exclusivos de EditorPax/
  // cotizarAlojamientoBernaloPublico.
  if (resultadoDescripcionBernalo.error) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_descripcion_paquetes_bernalo", resultadoDescripcionBernalo.error);
  }
  const descripcionPorPaquete = resultadoDescripcionBernalo.descripcionPorPaquete;

  // `config_sitio` ya no alimenta el header público. Se conserva el chequeo
  // de error/instrumentación tal cual (best-effort, nunca silencioso)
  // porque sigue siendo la misma consulta autoritativa.
  if (cfgSitio.error) {
    registrarErrorTecnico(FLUJO, flujoId, "datos_auxiliares_pagina", "error_config_sitio", cfgSitio.error);
  }
  registrarDatoPagina(FLUJO, flujoId, "datos_auxiliares_pagina", `consultas=1 detalle=config_sitio ${cfgSitio.error ? "resultado=error" : "resultado=ok"}`);
  registrarDatoPagina(FLUJO, flujoId, "paquetes_resumen", `hay_paquetes=${hayPaquetes} hay_porcion_terrestre=${hayPorcionTerrestre} hay_servicios=${hayServicios} hay_programas=${hayProgramas} hay_dinamicos=${hayDinamicos}`);
  // Medición pedida en esta ronda ("cuánto cambia la primera carga con el
  // mismo conjunto de datos"): con Paquetes/Porción terrestre/Receptivos/
  // Programas/Dinámicos ahora en carga diferida, lo único voluminoso que
  // esta página sigue transportando eager es Bernalo — se estima aparte de
  // "payload_inicial" (que en la ronda anterior medía `filas`/`programas`
  // completos) para que la comparación antes/después sea directa.
  const estHotelesBernalo = medirPayloadSiHabilitado(hotelesBernalo);
  registrarDatoPagina(FLUJO, flujoId, "payload_inicial", `hoteles_bernalo_entregados=${hotelesBernalo.length} ${textoEstimacionPayload(estHotelesBernalo)}`);

  // ⚠️ "preparacion_servidor" (revisión posterior, defecto "MEDICIÓN 'TOTAL'
  // INCORRECTA"): esta etapa termina ANTES del `return` de JSX — NO incluye
  // el procesamiento posterior del árbol React, la serialización RSC real,
  // la transmisión al navegador, la hidratación ni el pintado. Mucho menos
  // incluye NINGUNA carga diferida (Paquetes/Porción terrestre/Receptivos/
  // Programas/Dinámicos, ver app/tarifario/cargaDiferidaActions.ts) — esas
  // corren DESPUÉS, disparadas por el cliente, y cada una mide su propio
  // costo por separado. Comparar "preparacion_servidor" de antes/después de
  // esta ronda es justamente la medición pedida.
  registrarDatoPagina(FLUJO, flujoId, "preparacion_servidor", `invocacion_proceso=${invocacion}`);
  registrarEtapa(FLUJO, flujoId, "preparacion_servidor", _cronoPrep(), "ok");

  return (
    <div className="app-bg min-h-screen">
      {/* Header de marca — se pinta de inmediato, sin esperar ninguna carga
          diferida (Paquetes incluido). */}
      <header className="relative overflow-hidden bg-brand-gradient px-4 py-5 text-white shadow-md sm:px-6 sm:py-6">
        <div className="relative mx-auto flex w-full max-w-[1700px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Logo variant="white" height={72} priority className="h-14 w-auto sm:h-16 md:h-20" />
            <span className="hidden text-xs font-medium uppercase tracking-wide opacity-80 sm:inline">Tarifario 2026</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {esAgencia && (
              <span className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium">Modo agencia</span>
            )}
            {user ? (
              <a href="/dashboard" className="rounded-lg bg-white px-4 py-2 text-sm font-medium" style={{ color: "var(--brand-primary)" }}>
                Ir al panel →
              </a>
            ) : (
              <a href="/login" className="rounded-lg border border-white/60 px-4 py-2 text-sm font-medium text-white hover:bg-white/10">
                Ingreso al Portal
              </a>
            )}
            <CartDrawer checkoutHabilitado fotosPorHotel={fotosPorHotel} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1700px] px-4 pt-5 pb-8 md:px-6">
        {/* P1-1: un catálogo con SOLO hoteles por unidad es un catálogo
            válido — nunca "en preparación". Segunda ronda: `hayPaquetes` es
            ahora TAMBIÉN una sonda (Paquetes es carga diferida), y
            `hayPorcionTerrestre`/`hayServicios` se agregan para que un
            catálogo con SOLO Receptivos (o solo Porción terrestre) tampoco
            quede atrapado detrás de esta guarda — Porción terrestre y
            Receptivos deben seguir siendo alcanzables aunque Paquetes esté
            vacío. */}
        {!hayPaquetes && !hotelesBernalo.length && !hotelesSolicitud.length && !hayProgramas && !hayDinamicos && !hayPorcionTerrestre && !hayServicios ? (
          <p className="py-20 text-center text-gray-400">Tarifario en preparación.</p>
        ) : (
          <TarifarioPublic
            paquetesDiferidos
            hayProgramas={hayProgramas}
            hayDinamicos={hayDinamicos}
            evaluarDinamico={evaluarSeleccionDin}
            vistaInicial={sp.vista === "dinamicos" ? "dinamicos" : undefined}
            dinAbierto={typeof sp.din === "string" && /^\d+:(\d+|x)$/.test(sp.din) ? sp.din : null}
            puedeReservar={puedeReservar}
            fotosPorHotel={fotosPorHotel}
            galeriaPorHotel={galeriaPorHotel}
            infoPorHotel={infoPorHotel}
            descripcionPorPaquete={descripcionPorPaquete}
            hotelesBernalo={hotelesBernalo}
            hotelesSolicitud={hotelesSolicitud}
            hotelIdsUnidadAutoritativos={hotelIdsUnidadAutoritativos}
            prioridadesRecomendados={prioridadesRecomendados}
            textosCategoria={resultadoTextosCategoria.textos}
          />
        )}
      </main>
    </div>
  );
}
