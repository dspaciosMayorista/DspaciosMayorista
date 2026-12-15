# Concurrencia real (dos sesiones PostgreSQL genuinas, sin Docker)

`supabase/scripts/pglite_cadena/` (PGlite, Postgres/WASM en proceso) es **una sola conexión** —
no sirve para probar dos sesiones que de verdad compitan por un candado (`FOR UPDATE`). Para eso
hace falta un servidor Postgres real con dos conexiones TCP separadas. Sin Docker (prohibido en
este equipo) se consigue con **`embedded-postgres`**: un binario NATIVO de PostgreSQL (no WASM, no
contenedor) que el propio paquete de npm descarga para la plataforma (`@embedded-postgres/windows-x64`
en este equipo, PostgreSQL 19 real) y arranca como un proceso normal, en un puerto local. Cada
`pg.Client` que se conecta a ese puerto es una sesión Postgres genuina, con su propio backend — el
`FOR UPDATE` que tome una sesión bloquea de verdad a la otra, y el log del propio servidor lo
confirma línea por línea (`"process <pid> still waiting for ShareLock ... Process holding the lock:
<otro pid>"` → `"process <pid> acquired ShareLock ... after N ms"`).

Igual que PGlite: **ninguno de los dos paquetes (`embedded-postgres`, `pg`) es dependencia del
repo** — se instalan en una carpeta temporal fuera del repo (ver receta abajo), nunca se tocan
`package.json`/`pnpm-lock.yaml`. Es más pesado que PGlite (baja/arranca un cluster real, corre
`initdb` de verdad) — úsalo solo cuando la prueba necesite concurrencia genuina entre sesiones; para
todo lo demás (preflight/postcheck/batería de un solo cliente) sigue siendo más simple y rápido usar
`pglite_cadena`.

## Receta

```sh
mkdir epg && cd epg
npm init -y
npm i embedded-postgres pg      # NO en el repo — carpeta temporal
cp <esta carpeta>/concurrencia_201_bernalo_multi.mjs .
node concurrencia_201_bernalo_multi.mjs <ruta a dspacios-travel>
```

El script: arranca un cluster Postgres real efímero (`persistent: false`, se borra solo al
terminar) con `--encoding=UTF8 --locale=C` (el locale regional de Windows por defecto elige
WIN1252, que no puede representar los caracteres de los comentarios UTF-8 de las migraciones) →
crea el mismo "entorno" de Supabase (roles `anon`/`authenticated`/`service_role`, esquemas
`auth`/`storage`) importándolo DIRECTO de `supabase/scripts/pglite_cadena/entorno.mjs` (nunca lo
copia a mano, para no divergir en silencio de lo que usa la batería PGlite) → repite la cadena
REAL y COMPLETA de migraciones del repo (no se detiene en un número fijo) + monta el fixture →
abre DOS `pg.Client` separados y lanza el guardado de cada uno con el timing controlado para que de
verdad se solapen → verifica el resultado con una tercera conexión de solo lectura.

## `concurrencia_201_bernalo_multi.mjs` — qué prueba

El RPC `crear_pasajeros_contrato_multi_con_sillas` (migración 201,
`20260601000201_pasajero_antes_contrato_vuelos.sql`) — el mismo que usa
`convertirCotizacionCarrito` para reservar sillas de cualquier ítem tipo bloqueo, Bernalo incluido
(el candado no tiene nada específico de Bernalo: es el mismo `_ajustar_sillas_bloqueo_nucleo` para
cualquier item "bloqueo"). Fixture: un bloqueo con `cupos_total = 1` (el ÚLTIMO cupo) y dos
contratos (`ventas`) distintos que intentan reservarlo al mismo tiempo. La sesión A toma el
candado (`FOR UPDATE` explícito sobre el pool de sillas del bloqueo) y lo mantiene abierto con
`pg_sleep(2)` DENTRO de su propia transacción antes de llamar al RPC de verdad (su propio `FOR
UPDATE` sobre las mismas filas, en la misma transacción, es un no-op inmediato); la sesión B llama
al RPC real ~400ms después, mientras A sigue "dormida" con el candado tomado.

Resultado observado (corrida real, 2026-12-14): la sesión B quedó bloqueada 1661ms — Postgres lo
registra en su propio log: *"process 13708 still waiting for ShareLock on transaction 999 after
1009.131 ms ... Process holding the lock: 5064"* → *"process 13708 acquired ShareLock ... after
1606.867 ms"* — bloqueo real a nivel del gestor de candados de Postgres, entre dos backends de
verdad, no una simulación. Además se muestreó `pg_stat_activity` (tercera conexión, de solo
lectura) y capturó al backend de B con `wait_event_type = 'Lock'` mientras esperaba. Al terminar:
exactamente 1 silla en el bloqueo, asignada al contrato que ganó (A); el contrato perdedor (B) no
dejó ningún pasajero huérfano (el `RAISE EXCEPTION` revirtió TODO el RPC, pasajero incluido, no
solo la silla) ni ninguna silla a medio asignar. 11/11 comprobaciones en verde.

**Esta corrida también sirvió para confirmar, aparte de la concurrencia, que la cadena COMPLETA de
migraciones del repo (319 archivos en la rama `claude/13-14-bernalo-recorrido`, la más reciente
`20260601000352_regeneracion_automatica_fallida.sql`) aplica limpio sobre Postgres NATIVO real (no
solo sobre PGlite/WASM, que es lo único que prueba `pglite_cadena`) — algo que ninguna otra prueba
de este repo había verificado todavía contra un motor nativo.**

## Límites

- Un cluster Postgres real por corrida (arranca/inicializa en unos segundos, mucho más pesado que
  PGlite) — no pensado para correr en cada guardado de una batería grande, solo para la prueba de
  concurrencia puntual que de verdad lo necesita.
- `embedded-postgres` no tiene ninguna versión publicada como "estable" (todas son alpha/beta) —
  aceptable para una verificación puntual y descartable, no para depender de él en CI/producción.
- El puerto debe estar libre; si una corrida anterior terminó mal (crash, o un `process.exit()`
  que corta el apagado asíncrono de `embedded-postgres` a mitad de camino — confirmado en una
  corrida real de este script: dejó un `postgres.exe` huérfano reteniendo la memoria compartida
  del cluster, y la siguiente corrida falló en `initdb` con *"pre-existing shared memory block is
  still in use"*), puede quedar un proceso `postgres.exe` huérfano reteniéndolo — revisar con
  `tasklist | grep postgres` / `netstat -ano | grep <puerto>` antes de reintentar, y preferir
  `process.exitCode` a `process.exit()` para dejar que el apagado async termine solo.
