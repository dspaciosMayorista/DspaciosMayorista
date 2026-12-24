# Concurrencia real (dos sesiones PostgreSQL genuinas, sin Docker)

`supabase/scripts/pglite_cadena/` (PGlite, Postgres/WASM en proceso) es **una sola conexión** —
no sirve para probar dos sesiones que de verdad compitan por un candado (`FOR UPDATE`). Para eso
hace falta un servidor Postgres real con dos conexiones TCP separadas. Sin Docker (prohibido en
este equipo) se consigue con **`embedded-postgres`**: un binario NATIVO de PostgreSQL (no WASM, no
contenedor) que el propio paquete de npm descarga para la plataforma (`@embedded-postgres/windows-x64`
en este equipo) y arranca como un proceso normal, en un puerto local. Cada `pg.Client` que se
conecta a ese puerto es una sesión Postgres genuina, con su propio backend — el `FOR UPDATE` que
tome una sesión bloquea de verdad a la otra, y el log del propio servidor lo confirma línea por
línea (`"process <pid> still waiting for ShareLock ... Process holding the lock: <otro pid>"`).

Igual que PGlite: **ninguno de los dos paquetes (`embedded-postgres`, `pg`) es dependencia del
repo** — se instalan en una carpeta temporal fuera del repo (ver receta abajo), nunca se tocan
`package.json`/`pnpm-lock.yaml`. Es más pesado que PGlite (baja/compila binarios reales, corre
`initdb` de verdad) — úsalo solo cuando la prueba necesite concurrencia genuina entre sesiones; para
todo lo demás (preflight/postcheck/batería de un solo cliente) sigue siendo más simple y rápido usar
`pglite_cadena`.

## Receta

```sh
mkdir epg && cd epg
npm init -y
npm i embedded-postgres pg      # NO en el repo — carpeta temporal
cp <esta carpeta>/concurrencia_359.mjs .
node concurrencia_359.mjs <ruta a dspacios-travel>
```

El script: arranca un cluster Postgres real efímero (`persistent: false`, se borra solo al
terminar) con `--encoding=UTF8 --locale=C` (el locale regional de Windows por defecto elige
WIN1252, que no puede representar los caracteres de los comentarios UTF-8 de las migraciones) →
crea el mismo "entorno" de Supabase (roles `anon`/`authenticated`/`service_role`, esquemas
`auth`/`storage`) que usa `pglite_cadena` → repite la cadena real de migraciones hasta un número
razonable (ajustar la constante `HASTA` si la migración que se está probando depende de algo más
reciente) + la migración bajo prueba → monta el fixture → abre DOS `pg.Client` separados y lanza
el guardado de cada uno con el timing controlado para que de verdad se solapen → verifica el
resultado con una tercera conexión de solo lectura.

## `concurrencia_359.mjs` — qué prueba

Migración 359 (`guardar_ficha_destino`, ver `docs/tecnico/sitio-web-cms.md` §11.1): dos sesiones
reales llaman la función al mismo tiempo sobre un destino activo con hero/plan/texto pero **sin
ningún aviso previo**. La sesión A toma el candado (`FOR UPDATE` explícito) y lo mantiene abierto
con `pg_sleep(2)` DENTRO de su propia transacción antes de llamar a la función de verdad (su propio
`FOR UPDATE` sobre la misma fila, en la misma transacción, es un no-op inmediato); la sesión B
llama la función ~400ms después, mientras A sigue "dormida" con el candado tomado.

Resultado observado (corrida real, 2026-12-11): la sesión B quedó bloqueada 1666ms (Postgres lo
registra en su propio log: *"process 19880 still waiting for ShareLock ... Process holding the
lock: 6188"* → *"process 19880 acquired ShareLock ... after 1623.060 ms"*) — bloqueo real a nivel
del gestor de candados de Postgres, entre dos backends de verdad, no una simulación. Al terminar
ambas: exactamente 4 filas en `web_secciones` (una por bloque — hero/plan/texto/aviso, nunca
duplicada) y el contenido final es ÍNTEGRAMENTE el de la sesión que confirmó al final (B) — nunca
una mezcla de campos de las dos llamadas. 6/6 comprobaciones en verde.

## Límites

- Un cluster Postgres real por corrida (arranca/inicializa en unos segundos, mucho más pesado que
  PGlite) — no pensado para correr en cada guardado de una batería grande, solo para la prueba de
  concurrencia puntual que de verdad lo necesita.
- `embedded-postgres` no tiene ninguna versión publicada como "estable" (todas son alpha/beta) —
  aceptable para una verificación puntual y descartable, no para depender de él en CI/producción.
- El puerto (`28432` en el script) debe estar libre; si una corrida anterior terminó mal (crash sin
  llegar a `pgServer.stop()`), puede quedar un proceso `postgres` huérfano reteniéndolo — revisar
  con `tasklist | grep postgres` / `netstat -ano | grep 28432` antes de reintentar.
