// #14-A — el BNC (impuesto no comisionable) que liquida el servidor NO depende de lo que la sesión pueda leer: un aliado B2B (sin acceso a armado_paquetes por RLS) obtenía impuesto 0 y su plan
// de comisión nacía con la base inflada (hallado en el recorrido real de la app compilada). Prueba de cableado + recorrido real: 102/humo (escenario 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../lib/reservar/computo.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("la configuración de impuesto del paquete (tipo y fijo) se lee con la llave de servicio (con la sesión solo si no hay llave), nunca solo con la sesión", () => {
  const i = src.indexOf("const lectorImpuesto");
  assert.ok(i > 0, "existe el lector del impuesto");
  const trozo = src.slice(i, i + 1600);
  assert.match(trozo, /process\.env\.SUPABASE_SERVICE_ROLE_KEY \? createAdminClient\(\) : sb/);
  assert.match(trozo, /srv:armado_paquetes:impuesto_cfg/);
  assert.match(trozo, /lectorImpuesto\s*\n\s*\.from\("armado_paquetes"\)/);
  assert.match(trozo, /\.select\("impuesto_tipo, impuesto_fijo"\)/);
  assert.doesNotMatch(src, /sb:armado_paquetes:impuesto_fijo/, "ya no se lee con la sesión");
  assert.doesNotMatch(src, /sb:armado_paquetes:impuesto_cfg/, "ya no se lee con la sesión");
});

// Modo `tiquete`: la BNC debe leer la tarifa del MISMO vuelo (bloqueo/empaquetado/salida) que se está cotizando con
// el mismo lector preferente de servicio — nunca solo con la sesión del aliado B2B (mismo riesgo que `impuesto_fijo`:
// sin llave de servicio, la sesión de un aliado no lee `bloqueos_vuelo`/`empaquetados`/`salidas_dinamicas` por RLS).
test("la tarifa del vuelo para el BNC en modo tiquete se lee con el mismo lector preferente de servicio", () => {
  const i = src.indexOf("const lectorImpuesto");
  const j = src.indexOf("resolverDatosVuelo(lectorImpuesto, origen)", i);
  assert.ok(j > i, "el BNC en modo tiquete reutiliza `lectorImpuesto` para resolver el vuelo");
});
