// BD Supabase/PostgREST mutable EN MEMORIA, para pruebas de EJECUCIÓN REAL
// de Server Actions que escriben (insert/update/upsert/delete) y llaman
// `.rpc(...)`. Adaptado del motor genérico de `pruebas/support/
// fechaNegocioArnes.ts::crearBD` (misma forma de API: select/eq/in/is/not/
// gt/gte/lt/lte/order/limit/range + insert/update/upsert/delete + rpc con
// manejadores inyectables) — SIN la parte de jsdom/registerHooks de ese
// archivo (pensada para pruebas `.react.ts`; aquí no hace falta: las
// pruebas que usan este soporte son `.test.ts` planos con `mock.module`,
// mismo patrón que `pruebas/checkoutVinculoServicios.test.ts`).
//
// Tablas no sembradas devuelven `[]` (nunca lanzan) — una consulta a una
// tabla que la prueba no necesita simplemente no encuentra nada, igual que
// Postgres con una tabla vacía.
export type Fila = Record<string, unknown>;
export type ManejadorRpc = (args: Record<string, unknown>) => unknown;

// `defaults[tabla]` simula un DEFAULT de columna de Postgres (ej.
// `cotizaciones.estado default 'abierta'`, migración 054): se aplica SOLO en
// `insert`, y SOLO quedan sus claves si el insert real (producción) no las
// trae — el código bajo prueba (ej. `crearCotizacionCarrito`) nunca estampa
// `estado` al insertar una cotización, confiando en ese default real; sin
// esto, la fila quedaría con `estado: undefined` y el flujo de conversión,
// que SÍ depende de distinguir "abierta" de "convertida"/"descartada", se
// probaría sobre un estado que Postgres nunca produciría.
export function crearBdMutable(
  semilla: Record<string, Fila[]> = {},
  rpcs: Record<string, ManejadorRpc> = {},
  defaults: Record<string, Fila> = {},
) {
  const tablas = new Map<string, Fila[]>();
  const sec = new Map<string, number>();
  const filas = (t: string) => {
    if (!tablas.has(t)) tablas.set(t, []);
    return tablas.get(t)!;
  };
  const nuevoId = (t: string) => {
    const n = Math.max(sec.get(t) ?? 0, ...filas(t).map((f) => Number(f.id) || 0)) + 1;
    sec.set(t, n);
    return n;
  };
  for (const [t, fs] of Object.entries(semilla)) filas(t).push(...fs.map((f) => ({ ...f })));

  function from(tabla: string) {
    type Filtro = (f: Fila) => boolean;
    const q = {
      op: "select" as "select" | "insert" | "update" | "upsert" | "delete",
      payload: null as unknown, conflicto: "id", filtros: [] as Filtro[],
      orden: [] as Array<[string, boolean]>, limite: Infinity,
      rango: null as [number, number] | null, conteo: false,
    };
    const ejecutar = (unico: boolean) => {
      const coinciden = () => filas(tabla).filter((f) => q.filtros.every((fn) => fn(f)));
      let data: Fila[] = [];
      let total = 0;
      if (q.op === "insert") {
        const lista = (Array.isArray(q.payload) ? q.payload : [q.payload]) as Fila[];
        data = lista.map((f) => ({ id: f.id ?? nuevoId(tabla), created_at: new Date().toISOString(), ...(defaults[tabla] ?? {}), ...f }));
        filas(tabla).push(...data);
      } else if (q.op === "upsert") {
        const lista = (Array.isArray(q.payload) ? q.payload : [q.payload]) as Fila[];
        const claves = q.conflicto.split(",").map((s) => s.trim());
        data = lista.map((f) => {
          const ex = filas(tabla).find((x) => claves.every((k) => x[k] === f[k]));
          if (ex) return Object.assign(ex, f);
          const fila = { id: f.id ?? nuevoId(tabla), ...f };
          filas(tabla).push(fila);
          return fila;
        });
      } else if (q.op === "update") {
        data = coinciden();
        for (const f of data) Object.assign(f, q.payload as Fila);
      } else if (q.op === "delete") {
        const borrar = new Set(coinciden());
        tablas.set(tabla, filas(tabla).filter((f) => !borrar.has(f)));
        data = [...borrar];
      } else {
        data = [...coinciden()];
        for (const [col, asc] of [...q.orden].reverse()) {
          data.sort((a, b) => {
            const x = a[col] as never, y = b[col] as never;
            return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
          });
        }
        data = data.slice(0, q.limite);
        total = data.length;
        if (q.rango) data = data.slice(q.rango[0], q.rango[1] + 1);
      }
      if (!unico) return q.conteo ? { data, error: null, count: total } : { data, error: null };
      return { data: data[0] ?? null, error: null };
    };
    const b = {
      select: (_c?: string, o?: { count?: string }) => { if (o?.count) q.conteo = true; return b; },
      range: (d: number, h: number) => { q.rango = [d, h]; return b; },
      insert: (p: unknown) => { q.op = "insert"; q.payload = p; return b; },
      update: (p: unknown) => { q.op = "update"; q.payload = p; return b; },
      upsert: (p: unknown, o?: { onConflict?: string }) => { q.op = "upsert"; q.payload = p; q.conflicto = o?.onConflict ?? "id"; return b; },
      delete: () => { q.op = "delete"; return b; },
      eq: (k: string, v: unknown) => { q.filtros.push((f) => f[k] === v); return b; },
      neq: (k: string, v: unknown) => { q.filtros.push((f) => f[k] !== v); return b; },
      in: (k: string, v: unknown[]) => { q.filtros.push((f) => v.includes(f[k])); return b; },
      is: (k: string, v: unknown) => { q.filtros.push((f) => (f[k] ?? null) === v); return b; },
      not: (k: string, op: string, v: string | null) => {
        if (op === "is") { q.filtros.push((f) => (f[k] ?? null) !== v); return b; }
        if (op !== "in" || v == null) throw new Error(`fakeBdMutable: .not(${k}, ${op}) no simulado`);
        const lista = v.replace(/^\(|\)$/g, "").split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
        q.filtros.push((f) => !lista.includes(String(f[k])));
        return b;
      },
      lt: (k: string, v: never) => { q.filtros.push((f) => (f[k] as never) < v); return b; },
      lte: (k: string, v: never) => { q.filtros.push((f) => (f[k] as never) <= v); return b; },
      gt: (k: string, v: never) => { q.filtros.push((f) => (f[k] as never) > v); return b; },
      gte: (k: string, v: never) => { q.filtros.push((f) => (f[k] as never) >= v); return b; },
      order: (k: string, o?: { ascending?: boolean }) => { q.orden.push([k, o?.ascending !== false]); return b; },
      limit: (n: number) => { q.limite = n; return b; },
      maybeSingle: async () => ejecutar(true),
      single: async () => ejecutar(true),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(ejecutar(false)).then(res, rej),
    };
    return b;
  }
  const sb = {
    from,
    auth: { getUser: async () => ({ data: { user: { id: "u-prueba", email: "prueba@dspacios.test" } }, error: null }) },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      const manejador = rpcs[fn];
      if (!manejador) throw new Error(`fakeBdMutable: rpc no simulado: ${fn}`);
      const r = await manejador(args);
      if (r && typeof r === "object" && "__error" in r) return { data: null, error: (r as { __error: unknown }).__error };
      return { data: r, error: null };
    },
  };
  return { sb, filas, tablas, nuevoId };
}
