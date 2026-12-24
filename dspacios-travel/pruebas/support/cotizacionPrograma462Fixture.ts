// Fixture sintético compartido (R462-2): un Programa publicado con UNA salida, y los tres actores que pueden cotizarlo
// (visitante anónimo, aliado agencia, aliado freelance) más personal interno. Solo datos inventados.
import { usarBD, type ManejadorRpc } from "./fechaNegocioArnes.ts";

export type Actor = "anonimo" | "interno" | "agencia" | "freelance";
const USUARIOS = [
  { id: "u-interno", email: "interno@example.test", nombre: "Interno", rol: "superadmin", activo: true, tenant: "mayorista" },
  { id: "u-agencia", email: "agencia@example.test", nombre: "Viajes d'Ávila S.A.S.", rol: "agencia", activo: true, tenant: "mayorista", aliado_id: 501 },
  { id: "u-freelance", email: "freelance@example.test", nombre: "José Núñez-Peña", rol: "freelance", activo: true, tenant: "mayorista", aliado_id: 502 },
];
const ALIADOS = [
  { id: 501, nombre: "Viajes d'Ávila S.A.S.", nit: "900123456-7", tipo_documento: "NIT", tipo: "agencia", activo: true },
  { id: 502, nombre: "José Núñez-Peña", nit: "1001", tipo_documento: "CC", tipo: "freelance", activo: true },
];

export function montarBD(actor: Actor, rpcs: Record<string, ManejadorRpc> = {}) {
  const bd = usarBD({
    usuarios: USUARIOS,
    aliados: ALIADOS,
    programas: [{ id: 3, nombre: "Programa sintético", moneda: "COP", pct_mk: 0, pct_fee_tarjeta: 0, asistencia_medica_dia: 0, modo_precio: "salida", modo_precio_matriz: "neto", dias: 2, noches: 1, proveedor_id: 9, vigencia_desde: null, vigencia_hasta: null, publicado: true, destino_fijo_id: 1, restriccion_comercial: "normal", regla_comisionable: false, regla_comisionable_modalidad_mk: "historica", regla_comisionable_modo: "pct", regla_comisionable_valor: 0, regla_comisionable_pct_comision: 0, proveedores: { nombre: "Proveedor sintético" } }],
    programa_salidas: [{ id: 11, programa_id: 3, orden: 0, fecha_desde: "2027-03-15", fecha_hasta: "2027-03-15", noches: 1, bajo_solicitud: false, neto_doble: 1000000 }],
    programa_dias: [{ programa_id: 3, dia: 1, titulo: "Día 1", descripcion: "x" }, { programa_id: 3, dia: 2, titulo: "Día 2", descripcion: "x" }],
    programa_servicios: [], programa_categorias: [], programa_precios: [],
  }, rpcs);
  const usuario = actor === "anonimo" ? null : { id: { interno: "u-interno", agencia: "u-agencia", freelance: "u-freelance" }[actor], email: `${actor}@example.test` };
  (bd.sb.auth as { getUser: unknown }).getUser = async () => ({ data: { user: usuario }, error: null });
  return bd;
}

export const ENTRADA = (actor: Actor, nombres: string, apellidos: string, claveEnvio = "11111111-1111-4111-8111-111111111111") => ({
  programaId: 3, categoriaId: 11, salidaId: 11, fechaIda: "2027-03-15", paxPorAcom: { doble: 1 }, ninos: 0, infantes: 0, serviciosAdicionales: [], claveEnvio,
  ...(actor === "agencia" || actor === "freelance" ? { modoCompra: "comisionable" as const } : {}),
  cliente: { nombres, apellidos, telefono: "3001234567", email: "cliente@example.test" },
});
