// Router determinista del asistente del Portal B2B — primer corte (#56-portal-b2b, diseño).
// Puro: sin I/O propio (los `servicios` llegan inyectados, mismo patrón que
// `lib/salesbot/conversacion/flujo.ts`), así se prueba entero sin base de datos.
//
// INVARIANTE DE SEGURIDAD: `identidad` es SIEMPRE un parámetro aparte de `entrada.texto`. El
// texto solo elige QUÉ intención y, como mucho, un número de búsqueda; CADA servicio inyectado
// ya recibe `identidad` y es el ÚNICO que decide qué datos trae — nunca algo que `entrada`
// pudiera nombrar directamente. Así una cotización/soporte ajeno es estructuralmente
// irrecuperable: nunca se pide "trae la cotización número X", se pide "trae las cotizaciones
// de ESTA identidad" y LUEGO se busca X adentro de lo ya autorizado.
import type { CotizacionResumen, EntradaAsistente, FaqAprobada, IdentidadPortal, MensajeBot, SoporteResumen } from "./contrato.ts";
import { clasificarIntencion, extraerNumero } from "./interpretar.ts";
import { emparejarFaq } from "./faq.ts";

export type ServiciosAsistente = {
  /** Preguntas frecuentes APROBADAS visibles para este tenant (compartidas o propias). Nunca pendientes/rechazadas. */
  faqAprobadas: (identidad: IdentidadPortal) => Promise<FaqAprobada[]>;
  /** Mismo conjunto que ya ve `/portal/b2b/cotizaciones` para esta identidad (directas + asistidas). */
  cotizacionesPropias: (identidad: IdentidadPortal) => Promise<CotizacionResumen[]>;
  /** Mismo conjunto que ya ve `/portal/b2b/cartera` para esta identidad (soportes vigentes de sus contratos propios). */
  soportesPropios: (identidad: IdentidadPortal) => Promise<SoporteResumen[]>;
  /** Abre el traspaso a un asesor para la conversación de esta identidad. */
  pedirAsesor: (identidad: IdentidadPortal) => Promise<void>;
};

const SIN_ASESOR_DISPONIBLE =
  "Listo, dejé tu consulta para un asesor. Puede que no haya nadie disponible en este instante — vuelve a esta conversación más tarde y verás la respuesta aquí mismo, en la plataforma.";

const SIN_COINCIDENCIA =
  "No tengo una respuesta verificada para eso. Puedo pasarte con un asesor si quieres, o intenta describirlo de otra forma.";

function formatearCotizaciones(filas: CotizacionResumen[], numero: string | null): MensajeBot {
  if (numero) {
    const hallada = filas.find((f) => String(f.id) === numero || f.codigo === numero);
    if (!hallada) {
      // Nunca "existe pero no es tuya": solo se sabe lo que YA está autorizado.
      return { texto: `No encontré la cotización ${numero} entre las tuyas.`, intencion: "cotizaciones", fuente: null };
    }
    return {
      texto: `Tu cotización ${hallada.codigo} está "${hallada.estado}"${hallada.destino ? ` (${hallada.destino})` : ""}.`,
      intencion: "cotizaciones",
      fuente: `cotizacion:${hallada.id}`,
    };
  }
  if (filas.length === 0) return { texto: "No tienes cotizaciones abiertas por ahora.", intencion: "cotizaciones", fuente: null };
  const abiertas = filas.filter((f) => f.estado === "abierta").length;
  return { texto: `Tienes ${filas.length} cotización(es), ${abiertas} abierta(s) en este momento.`, intencion: "cotizaciones", fuente: null };
}

function formatearSoportes(filas: SoporteResumen[], numero: string | null): MensajeBot {
  if (numero) {
    const hallado = filas.find((f) => String(f.id) === numero || f.numeroContrato === numero);
    if (!hallado) return { texto: `No encontré un soporte ${numero} entre los tuyos.`, intencion: "soportes", fuente: null };
    return { texto: `El soporte del contrato ${hallado.numeroContrato} está vigente, subido el ${hallado.subidoEn}.`, intencion: "soportes", fuente: `soporte:${hallado.id}` };
  }
  if (filas.length === 0) return { texto: "No tienes soportes de pago vigentes por ahora.", intencion: "soportes", fuente: null };
  return { texto: `Tienes ${filas.length} soporte(s) de pago vigente(s).`, intencion: "soportes", fuente: null };
}

export async function responderAsistente(identidad: IdentidadPortal, entrada: EntradaAsistente, servicios: ServiciosAsistente): Promise<MensajeBot> {
  const intencion = clasificarIntencion(entrada.texto);
  const numero = extraerNumero(entrada.texto);

  if (intencion === "asesor") {
    await servicios.pedirAsesor(identidad);
    return { texto: SIN_ASESOR_DISPONIBLE, intencion: "asesor", fuente: null };
  }
  if (intencion === "cotizaciones") {
    return formatearCotizaciones(await servicios.cotizacionesPropias(identidad), numero);
  }
  if (intencion === "soportes") {
    return formatearSoportes(await servicios.soportesPropios(identidad), numero);
  }
  // 'faq' y 'desconocida' comparten camino: buscar en lo aprobado; sin coincidencia, decirlo.
  const candidatas = await servicios.faqAprobadas(identidad);
  const hallada = emparejarFaq(entrada.texto, candidatas);
  if (hallada) return { texto: hallada.respuesta, intencion: "faq", fuente: `faq:${hallada.id}` };
  return { texto: SIN_COINCIDENCIA, intencion: "desconocida", fuente: null };
}
