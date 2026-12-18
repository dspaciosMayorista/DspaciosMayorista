import test from "node:test";
import assert from "node:assert/strict";
import { huellaOfertaCotizacionPrograma, type OfertaCotizacionPrograma } from "../lib/programas/huellaOfertaCotizacion461.ts";

const base: OfertaCotizacionPrograma = { programaId: 7, categoriaId: 3, fechaIda: "2027-03-15", paxPorAcom: { doble: 1 }, ninos: 1, infantes: 0, serviciosAdicionales: [5, 2], tipoAsesor: "interno" };

test("la huella no depende del orden de los servicios ni de las habitaciones en cero", () => {
  assert.equal(huellaOfertaCotizacionPrograma(base), huellaOfertaCotizacionPrograma({ ...base, serviciosAdicionales: [2, 5, 5], paxPorAcom: { sencilla: 0, doble: 1 } }));
});

test("cualquier cambio de la oferta cambia la huella (programa, fecha, habitaciones, niños, servicios, estancia, aliado, modalidad)", () => {
  const h = huellaOfertaCotizacionPrograma(base);
  const otros: OfertaCotizacionPrograma[] = [
    { ...base, programaId: 8 }, { ...base, fechaIda: "2027-03-16" }, { ...base, paxPorAcom: { doble: 2 } }, { ...base, ninos: 0 }, { ...base, infantes: 1 }, { ...base, serviciosAdicionales: [2] },
    { ...base, estancia: { hotelId: 1, modalidad: "privado", nochesAdicionales: 2 } }, { ...base, tipoAsesor: "freelance", aliadoId: 9, modoCompra: "neta" },
    { ...base, tipoAsesor: "freelance", aliadoId: 9, modoCompra: "comisionable" }, { ...base, tipoAsesor: "freelance", aliadoId: 10, modoCompra: "neta" }, { ...base, salidaId: 4 },
  ];
  const vistas = new Set([h, ...otros.map(huellaOfertaCotizacionPrograma)]);
  assert.equal(vistas.size, otros.length + 1);
});

test("un visitante y el personal interno comparten huella (la cotización del visitante la puede convertir el personal)", () => {
  assert.equal(huellaOfertaCotizacionPrograma(base), huellaOfertaCotizacionPrograma({ ...base, tipoAsesor: "interno", aliadoId: null, modoCompra: null }));
});
