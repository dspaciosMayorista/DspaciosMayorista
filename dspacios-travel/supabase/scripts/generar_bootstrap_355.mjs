// Genera supabase/scripts/bootstrap_355_conserva_avisos.sql a partir de la migración 355 ORIGINAL, que NO se edita (regla del proyecto).
// El bootstrap es idéntico a la 355 salvo dos sustituciones exactas y verificables:
//   1) el bloque que reemplaza avisos_tipo_check por una lista FIJA se cambia por la reconstrucción desde la definición vigente (patrón de la 343);
//   2) tras el primer `begin;` se agrega una guarda: si la 355 ya corrió en esa base, el bootstrap se niega.
// Uso (desde dspacios-travel/):  node supabase/scripts/generar_bootstrap_355.mjs [--verificar]
//   sin bandera: escribe el archivo.   --verificar: no escribe; sale con error si el archivo versionado no es exactamente la derivación vigente.
import { readFileSync, writeFileSync } from "node:fs";

const ORIGEN = "supabase/migrations/20260601000355_programa_comision_b2b.sql";
const DESTINO = "supabase/scripts/bootstrap_355_conserva_avisos.sql";
const original = readFileSync(ORIGEN, "utf8");
const eol = original.includes("\r\n") ? "\r\n" : "\n";
const L = (...lineas) => lineas.join(eol);

const BLOQUE_FIJO = /alter table public\.avisos drop constraint if exists avisos_tipo_check;\r?\nalter table public\.avisos add constraint avisos_tipo_check\r?\n  check \(tipo in \('soporte_pago_nuevo', 'soporte_pago_reemplazado', 'solicitud_contrato', 'programa_comision_sin_configurar'\)\);/;
if (!BLOQUE_FIJO.test(original)) throw new Error("No se encontró el bloque de avisos_tipo_check de la 355 (¿cambió la 355?).");

const BLOQUE_UNION = L(
  "-- BOOTSTRAP #461 (única diferencia con la 355 en este bloque): en vez de reemplazar el CHECK por una lista FIJA de 4 tipos, se reconstruye",
  "-- desde su definición VIGENTE y se le suma el tipo nuevo. Conserva todo tipo ya admitido (p. ej. cotizacion_publica de la 340 y compra_por_vencer",
  "-- de la 343), no borra avisos y no desactiva el CHECK. Si el CHECK no tiene la forma esperada, la transacción entera se ABORTA sin cambios.",
  "do $$",
  "declare v_def text; v_lista text;",
  "begin",
  "  select pg_get_constraintdef(oid) into v_def from pg_constraint where conrelid = 'public.avisos'::regclass and conname = 'avisos_tipo_check';",
  "  if v_def is null then raise exception 'BOOTSTRAP 355 ABORTADO: falta el CHECK avisos_tipo_check (281/323).'; end if;",
  "  if v_def not like '%programa_comision_sin_configurar%' then",
  "    v_lista := substring(v_def from 'ARRAY\\[(.*)\\]');",
  "    if v_lista is null then raise exception 'BOOTSTRAP 355 ABORTADO: no se pudo leer la lista de tipos de avisos_tipo_check: %', v_def; end if;",
  "    alter table public.avisos drop constraint avisos_tipo_check;",
  "    execute format('alter table public.avisos add constraint avisos_tipo_check check (tipo = any (array[%s, %L]))', v_lista, 'programa_comision_sin_configurar');",
  "  end if;",
  "end $$;",
);

const GUARDA = L(
  "",
  "-- BOOTSTRAP #461: solo para bases donde la 355 NO ha corrido. Si ya corrió, los avisos se reparan con la 362 (no con esto).",
  "do $$ begin",
  "  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programas' and column_name = 'pct_participacion_b2b') then",
  "    raise exception 'BOOTSTRAP 355 ABORTADO: la 355 ya está aplicada en esta base (existe programas.pct_participacion_b2b). Para los avisos use la 362.';",
  "  end if;",
  "end $$;",
);

const CABECERA = L(
  "-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════",
  "-- BOOTSTRAP de la migración 355 que CONSERVA los avisos (#461). GENERADO por supabase/scripts/generar_bootstrap_355.mjs a partir de la 355",
  "-- ORIGINAL (que no se edita). Úselo EN LUGAR de la 355 cuando `preflight_355` diga «USAR bootstrap_355»: es decir, cuando la base ya admite",
  "-- tipos de aviso que la lista fija de la 355 original borraría (o que harían fallar su ADD CONSTRAINT por filas existentes: la consolidación 340/343).",
  "-- Efecto: los MISMOS objetos que la 355 (columnas, funciones, ACL), más el tipo `programa_comision_sin_configurar` sumado a los ya admitidos.",
  "-- Una sola transacción: si algo falla, no queda nada a medias. No borra ni modifica avisos. Después siga con postcheck_355 → 360 → 361 → 362.",
  "-- NO lo use si la 355 ya corrió (se niega solo). Prueba: test_461_avisos_ruta.sh (equivalencia de objetos con la 355 original).",
  "-- ═══════════════════════════════════════════════════════════════════════════════════════════════════════════",
  "",
);

let salida = original.replace(BLOQUE_FIJO, () => BLOQUE_UNION);
const i = salida.search(/^begin;\r?$/m);
if (i < 0) throw new Error("La 355 no tiene `begin;` en una línea propia.");
const finLinea = salida.indexOf("\n", i);
salida = CABECERA + salida.slice(0, finLinea + 1).replace(/\r?\n$/, "") + eol + GUARDA.replace(/^\r?\n/, "") + eol + salida.slice(finLinea + 1);

if (process.argv.includes("--verificar")) {
  const actual = readFileSync(DESTINO, "utf8");
  if (actual !== salida) { console.error("El bootstrap versionado NO coincide con la derivación vigente de la 355. Regenere con: node supabase/scripts/generar_bootstrap_355.mjs"); process.exit(1); }
  console.log("bootstrap = derivación exacta de la 355 original");
} else {
  writeFileSync(DESTINO, salida);
  console.log(`escrito ${DESTINO} (${salida.length} caracteres)`);
}
