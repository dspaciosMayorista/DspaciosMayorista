# Sitio web público + CMS — hoja técnica

> Índice: [`README.md`](./README.md)

Sitio de marketing (`/sitio_web/*`) y su CMS de edición **in-situ** (`/cms`, estilo Webflow:
clic sobre el texto real y editarlo ahí mismo, no un panel/lista aparte).

---

## 1. Rutas del sitio público

- `app/sitio_web/layout.tsx` — shell, carga `getConfig()` + `getMenu()`.
- `app/sitio_web/page.jsx` — home vía `getPagina('inicio')`.
- `app/sitio_web/[slug]/page.jsx` — genérica; `slug==='inicio'` → `notFound()` (el home vive en
  `/sitio_web`, no en `/sitio_web/inicio`).
- `app/sitio_web/blog/page.jsx` — solo `getPagina('blog')` con una sección `blog_grid`, no es
  una página a medida.
- `app/sitio_web/blog/[id]/page.jsx` — `getBlogPost(id)` matchea por id O slug, renderiza
  `BlogDetalle` (no `PaginaRenderer`).
- `app/sitio_web/cotizar/page.jsx` + `CotizarClient.jsx`.

**Nota:** pese a que comentarios en el código mencionan `app/(sitio)`, la carpeta real es el
segmento plano `app/sitio_web/` (no un route group); `lib/sitio/rutas.ts` hardcodea `SITIO_BASE
= "/sitio_web"`.

## 2. Modelo de datos

- **`web_paginas`** (migración 079): `id, parent_id` (árbol), `slug` (único, UN solo segmento),
  `titulo, etiqueta_menu, tipo` (enum), `es_grupo_menu, en_menu, orden, seo_titulo,
  seo_descripcion, imagen_portada, activo`. RLS: select público donde `activo`, escritura solo
  superadmin.
- **`web_secciones`**: `id, pagina_id` (FK cascade), `tipo` (hero/texto/galeria/destinos_grid/
  experiencias/testimonios/blog_grid/cta/contacto de la migración, extendido en código con
  actividades/plan/flyers/consulta_disponibilidad), `orden, datos` (jsonb), `visible`. Misma RLS.
- **`web_blog`**, **`web_testimonios`**, **`web_config`** (migración 078, fila única `id=1`,
  incluye `extra jsonb` catch-all para campos agregados sin migración: `youtube_url,
  telefono_fijo, lineas_atencion`).
- **`web_paquetes`** (legacy, migración 078) — parece **SIN USO** en el código actual.
- **`web_destinos`** (migración 078) — leído por `getDestinos()` como fallback para secciones
  `destinos_grid` cuando una página no tiene subpáginas hijas.

## 3. Capa de lectura

- **`lib/sitio/paginas.ts`**: `getMenu`, `getPagina(slug)`, `getHijos(slug)` — cada función
  envuelve en try/catch + chequea `error||!data`, cayendo a contenido estático
  `PAGINAS_FALLBACK` ("El sitio nunca se ve vacío", comentario del código).
- **`lib/sitio/cms.ts`**: `getDestinos/getTestimonios/getBlog/getBlogPost/getConfig` — re-forma
  las columnas en español de la BD a la forma en inglés que ya esperan los componentes; mismo
  patrón de fallback a los arrays estáticos de `lib/sitio/data.js`/`CONFIG_FALLBACK`.
- **`lib/sitio/paginasFallback.ts`**: árbol de fallback estático (espeja
  `supabase/scripts/seed_web_paginas.sql`); define los tipos union canónicos
  `SeccionTipo`/`PaginaTipo`; contenido completo de seed para inicio/destinos-nacionales (+18
  subpáginas)/destinos-internacionales (+10 subpáginas)/experiencias/sobre-nosotros/contacto/blog.

## 4. Componentes de sección (`components/sitio/secciones/*`, 15 en total)

Hero, Texto, Galeria, DestinosGrid, Experiencias, Testimonios, BlogGrid, Cta, Contacto,
Actividades, Plan, Flyers, ConsultaDisponibilidad, **PaginaRenderer** (orquestador — regla
especial: una sección `actividades` seguida inmediatamente de `plan` renderiza ambas en un
grid a 2 columnas), **SeccionRenderer** (dispatcher, exporta el mapa `SECCION_COMPONENTES`,
reutilizado tal cual por la vista previa del CMS).

## 5. CMS — arquitectura de edición in-situ

Patrón central a entender:

- **`components/sitio/edicion/EdicionContext.jsx`**: provider `EdicionSeccion({value, children})`
  (`value = {editable, datos, set(campo, valor)}`) + hook `useEdicion()`. El sitio público
  **nunca** monta el provider, así que `editable` siempre es `false` ahí — cero cambio de
  comportamiento fuera del CMS.
- **`app/cms/editors/LienzoVivo.tsx`**: su `BloqueVivo` envuelve cada sección renderizada en
  `<EdicionSeccion value={{editable:true, datos, set:setCampo}}><SeccionRenderer .../></EdicionSeccion>`
  — el MISMO árbol de componentes que el sitio público, solo con `editable:true`.
- **`components/sitio/edicion/Editable.jsx`** — 3 primitivas:
  - `EditableText`: passthrough inerte fuera del CMS; `contentEditable` + `onBlur→ctx.set`
    dentro del CMS; detiene la propagación para que editar texto no dispare selección de
    bloque ni navegación.
  - `EditableImage`: `<img>` plano fuera del CMS (null en 404); dentro del CMS overlay
    "Cambiar imagen" usando la server action `subirArchivoWeb` + botón "pegar URL".
  - `EditableUrl`: no renderiza nada fuera del CMS; dentro, una pill "Enlace" que pide la URL
    con `window.prompt`.
- Estado de `LienzoVivo`: `orden` (drive de `Reorder.Group` de framer-motion), `datosLocal`
  (buffer de edición por sección), `sel`, `campos` (panel ⚙ abierto), `vista`
  ("escritorio"|"movil"), `estado`.
- **Reordenar** solo arranca desde un handle explícito de arrastre (`dragListener={false}` +
  `useDragControls()`), no al hacer clic en el bloque; al soltar llama
  `reordenarSecciones(pagina.id, ids)`.
- **Guardado con debounce**: `setCampo()` programa `actualizarSeccion(id, nuevo)` tras 700ms de
  inactividad por sección.
- **Barra por bloque**: drag handle, ⚙ (abre `SeccionForm` en slide-over), Copiar
  (`duplicarSeccion`), Ojo/OjoTachado (`toggleSeccionVisible`), Papelera (`eliminarSeccion`).
- `BloqueVivo.onClickCapture` guarda: ignora clics en la barra/`contentEditable`; bloquea clics
  en elementos de navegación (`preventDefault`/`stopPropagation`, los botones quedan inertes en
  el CMS); si no, selecciona el bloque.

### Secciones con edición inline (título/subtítulo/cuerpo/texto de botón/link)
Hero, Texto, Cta, Contacto, Actividades (solo titulo/intro), Plan (solo títulos de sección),
ConsultaDisponibilidad, DestinosGrid/Testimonios/BlogGrid/Experiencias/Galeria/Flyers (solo
texto de encabezado).

### Aún requieren el panel ⚙ `SeccionForm` (contenido tipo lista/array estructurado)
Galeria (`imagenes[]`), Experiencias (`items[]` con selector de ícono), Actividades (`items[]` +
`imagen_fondo`), Plan (arrays de viñetas incluye/no incluye), Flyers (`items[]`),
DestinosGrid/Testimonios/BlogGrid (el CONTENIDO de sus tarjetas se jala en vivo de los hijos de
`web_paginas`/`web_testimonios`/`web_blog` respectivamente, gestionado en las pestañas separadas
Testimonios/Blog del CMS — NO por sección), ConsultaDisponibilidad
(`destino`/`imagen_fondo`/`nueva_pestana`).

## 6. `app/cms/actions.ts`

Toda función llama primero `exigirSuperadmin()` ("No confiamos en la UI") y `revalidarSitio(slug?)`
al mutar. Clave: `crearSeccion`, `actualizarSeccion` (único camino de guardado para TODAS las
ediciones inline + los guardados de `SeccionForm`), `eliminarSeccion`, `toggleSeccionVisible`,
`reordenarSecciones` (valida que el set de ids enviado coincida exactamente con las secciones de
la página), `duplicarSeccion`, `moverSeccion` (alternativa legacy/sin uso al drag). Árbol de
páginas: `crearPagina`/`actualizarPagina`/`eliminarPagina` (cascade)/`togglePaginaActivo`/
`togglePaginaEnMenu`/`moverPagina`/`activarFichaDestino` (migración 359, §11.3).
`normalizarSlug()` obliga a un solo segmento URL-safe (sin `/`).

## 7. Contenedores

- `app/cms/page.tsx` (server, `force-dynamic`, chequea superadmin, carga TODAS las páginas/
  secciones incl. inactivas/ocultas + testimonios/blog/config crudos Y las versiones
  públicas-formadas `getConfig/getTestimonios/getBlog/getDestinos` para el contexto `sitio` de
  `LienzoVivo`).
- `app/cms/CmsClient.tsx` (4 pestañas: paginas/blog/testimonios/config).
- `app/cms/layout.tsx` (solo chequea que exista sesión — el candado real de superadmin está en
  `page.tsx`).

## 8. Storage

Bucket `web-cms` (migración 080, lectura pública, escritura solo superadmin vía RLS).
`app/cms/upload.ts::subirArchivoWeb(formData)`: re-valida superadmin, valida tamaño ≤15MB y
allowlist de mime, sanitiza el nombre de archivo, sube vía `createAdminClient()` (service-role)
— devuelve la URL pública. Llamado desde "Cambiar imagen" de `EditableImage` y desde
`app/cms/editors/SubirArchivo.tsx` (widget reusable).

**Fix confirmado de límite de body**: `next.config.ts` →
`experimental.serverActions.bodySizeLimit: "16mb"` — 1MB por encima del chequeo de 15MB de
`upload.ts` (el límite default de Next de 1MB para Server Actions rompía las subidas antes de
llegar a esa validación).

## 9. Toggle escritorio/móvil (LienzoVivo — páginas SIN la ficha común)

"Escritorio" = árbol in-situ en vivo (default). "Móvil" **no** reutiliza ese árbol — renderiza un
`<iframe src={previewSrc}>` (374×680 dentro de un marco de 390px) apuntando a la ruta pública
REAL, mostrando el último estado **guardado** (no las teclas en vivo), con el pie "Vista móvil
de la página publicada (refleja lo guardado)". ⚠️ Esto sigue así SOLO para `LienzoVivo`
(home/nosotros/contacto/blog/etc., y los destinos aún no activados en el piloto). Las páginas de
destino con `ficha_destino_activa=true` usan `DestinoForm`, que tiene su PROPIO mecanismo de
vista previa en vivo (sin guardar, en los dos tamaños) — ver §11.2.

## 10. WhatsApp de `/cotizar`

`getConfig()` → `web_config.whatsapp_numero`; el hardcodeado `'573212150582'` es solo un
fallback de último recurso (mismo patrón repetido independientemente en `Hero.jsx` y
`WhatsAppButton.jsx`), editable centralmente desde la pestaña "Configuración" del CMS
(`guardarConfig`).

## 11. Páginas de destino — formulario común + plantilla pública (migración 359)

> ⚠️ Esta migración pasó por DOS renumeraciones mientras se trabajaba en una rama aparte, por
> trabajo en paralelo que fue ocupando cada número antes de que esta se fusionara a `main`:
> **353** (ocupado por #490) → **354** (ocupado por Soportes, #463) → **359** (número vigente,
> confirmado libre tanto en `origin/main` como en el resto de ramas activas). Cada salto renombró
> el archivo, los 4 scripts, la batería del piloto, y todas las referencias en código/documentación
> (esquemas de prueba `t353`/`t353p` → `t354`/`t354p` → `t359`/`t359p`; IDs de fixtures
> `353xxx`/`354xxx` → `359xxx`) — mismo criterio que la renumeración 157→158 documentada en
> `CLAUDE.md`. La 357 también está tomada (WhatsApp → CRM) pero nunca llegó a usarse aquí. Nada de
> esto se ha aplicado todavía en ningún entorno real.

> Reemplaza, SOLO para `web_paginas.tipo = 'destino'` Y `ficha_destino_activa = true` (piloto, ver
> §11.3), el lienzo libre (bloques en cualquier orden/combinación) por una ficha fija y su
> plantilla pública correspondiente. Las demás páginas (otros tipos, y los destinos que aún no se
> activen) siguen usando `LienzoVivo` exactamente como antes — "conserva la página actual" para
> lo que no se haya adaptado todavía.

**Por qué:** inventario sobre producción (28 páginas `tipo='destino'`) mostró que las 18
nacionales ya montadas comparten EXACTAMENTE la misma composición — `hero` → `plan` → `texto`
("Actividades Imperdibles en X") —, con `plan.incluye_titulo/no_incluye_titulo` y
`hero.cta_texto/cta_url` 100% idénticos en las 18. Las 10 internacionales son placeholders (solo
`hero`, campos vacíos). Ningún destino usaba `actividades`/`galeria`/`cta`/`flyers`/
`consulta_disponibilidad` pese a estar disponibles en la paleta — el "lienzo libre" nunca se
aprovechó para destinos, solo generaba el riesgo de que cada uno terminara distinto.

- **`lib/sitio/destinoFicha.ts`** — única fuente de verdad, sin dependencias server-only (se
  importa igual desde el cliente, el servidor y la plantilla pública):
  - `FichaDestino` = `{ heroImagen, heroSubtitulo, incluye[], noIncluye[], textoTitulo,
    textoCuerpo, aviso }`.
  - `extraerFichaDestino(secciones)` — lee la PRIMERA sección de cada tipo
    (`hero`/`plan`/`texto`/`aviso`) de una página; nunca lanza (datos corruptos → campos vacíos).
  - `validarFichaDestino(ficha)` / `fichaEsValida(ficha)` — obligatorios: `heroImagen`, al menos
    1 ítem en `incluye`/`noIncluye`, `textoTitulo`, `textoCuerpo`. El `aviso` NUNCA es
    obligatorio.
  - Constantes estandarizadas (100% uniformes en los datos reales, ya no se piden en el
    formulario): `INCLUYE_TITULO`, `NO_INCLUYE_TITULO`, `HERO_CTA_TEXTO`, `HERO_CTA_URL`. El
    `hero.titulo` deja de ser un campo propio: siempre se escribe igual a `web_paginas.titulo`.
- **`components/sitio/secciones/Aviso.jsx`** (tipo de sección NUEVO, `aviso: {texto}`) — nota
  destacada opcional; `null` si `texto` está vacío. Registrado en
  `SeccionRenderer.SECCION_COMPONENTES`, en `TIPOS_SECCION` de `actions.ts` y en la paleta/
  `SeccionForm` de `LienzoVivo` (así cualquier página, no solo destinos, puede usarlo desde el
  lienzo libre si hiciera falta).
- **`components/sitio/secciones/DestinoTemplate.jsx`** — la plantilla pública. La llama
  `PaginaRenderer` cuando `usaPlantillaDestino(pagina.tipo, pagina.fichaDestinoActiva)` (antes de
  la rama genérica). Compone SIEMPRE Hero → Plan (solo si hay ítems) → Texto (solo si hay título o
  cuerpo) → Aviso (el propio componente decide si se muestra). El orden NUNCA depende del campo
  `orden` guardado en `web_secciones` — lo fija la plantilla, leyendo por tipo. Admite un prop
  `ficha` opcional: si llega, la usa DIRECTO en vez de leer `pagina.secciones` — es lo que permite
  reusar la MISMA función para la vista previa en vivo (§11.2) sin tocar la ruta pública.
- **`app/cms/editors/DestinoForm.tsx`** — formulario común que `CmsClient.tsx` monta en vez de
  `LienzoVivo` cuando `usaPlantillaDestino(paginaSel.tipo, paginaSel.ficha_destino_activa)`
  (slug/menú/SEO/portada siguen en `PaginaEditor`, sin cambios — son metadatos de página, no
  contenido de la ficha). Validación en vivo con `validarFichaDestino`; imagen del hero vía
  `SubirArchivo` (antes el `SeccionForm` genérico de `hero` solo aceptaba pegar una URL, sin botón
  de subida).
- **`app/cms/actions.ts::guardarFichaDestino(paginaId, ficha)`** — Server Action: re-valida
  `superadmin` en el servidor (mensaje rápido, sin gastar la llamada a la base) y delega TODO el
  guardado real en la RPC `guardar_ficha_destino` (§11.1, migración 359) — una sola llamada
  `sb.rpc(...)`, una sola transacción Postgres. Solo lee `web_paginas.slug` antes (de solo
  lectura, para revalidar la ruta correcta al final); la propia RPC vuelve a validar que la
  página exista, sea `tipo='destino'` Y esté activada (`ficha_destino_activa`).
- **`app/cms/actions.ts::activarFichaDestino(id, activa)`** — interruptor del piloto: un único
  `UPDATE` de `web_paginas.ficha_destino_activa`, igual patrón que `togglePaginaActivo`.
- **Pruebas unitarias puras (`test:unit`):** `pruebas/destinoFicha.test.ts` (con datos reales de
  Cartagena/San Andrés — extracción, validación, `usaPlantillaDestino`, contrato postMessage de
  §11.2) y dos guardas de cableado por lectura de código (nunca ejecutan nada):
  `pruebas/vistaPreviaDestinoSinEscritura.wiring.test.ts` (la vista previa nunca importa Supabase
  ni lee `web_paginas`/`web_secciones`) y `pruebas/destinoFormGuardadoWiring.test.ts`
  (`guardarFichaDestino` solo se llama dentro de `guardar()`, nunca en un `useEffect` — es lo que
  hace cierto que la URL pública real nunca se adelanta a lo guardado).
- **Pruebas `test:react` (pendiente agregar a `package.json`, mismo patrón de otras ramas
  recientes):** `pruebas/guardarFichaDestinoAction.react.ts` — ambas Server Actions contra un
  cliente de Supabase simulado (rol, ficha incompleta rechazada SIN llamar al RPC, argumentos
  exactos del RPC, traducción de un error del RPC, revalidación). Requiere la entrada
  `context.parentURL?.endsWith("/cms/actions.ts")` agregada a `pruebas/support/reactLoader.mjs`.
  La lógica de upsert/atomicidad DENTRO del RPC ya no se prueba desde TypeScript — vive en SQL
  (§11.1).

### 11.1 Guardado atómico + candado de concurrencia — `guardar_ficha_destino` (migración 359)

Antes de esta migración, `guardarFichaDestino` hacía el guardado con VARIAS llamadas PostgREST
separadas (un UPDATE/INSERT por sección) — si la última (el aviso) fallaba, hero/plan/texto ya
habían quedado confirmados: no era atómico. La migración 359 agrega
`public.guardar_ficha_destino(p_pagina_id, p_hero_subtitulo, p_hero_imagen, p_incluye, p_no_incluye, p_texto_titulo, p_texto_cuerpo, p_aviso)`
— **SECURITY INVOKER** (sin RLS que esquivar: la policy "web_secciones: superadmin" de la 079 ya
exige superadmin en cada INSERT/UPDATE/DELETE dentro de la función; el `if coalesce(public.mi_rol()::text,'') <> 'superadmin'`
explícito solo da un mensaje más claro que la violación de RLS cruda). Una sola llamada = una
sola transacción Postgres: si cualquier bloque falla — incluido el del aviso, que es el ÚLTIMO —
Postgres revierte TODO lo que esa llamada haya tocado, nunca queda hero/plan/texto a medio
guardar. Mismas reglas de obligatorio que `validarFichaDestino` (duplicadas a propósito: la base
nunca debe confiar solo en el cliente).

**Candado de concurrencia (el primer `select` del cuerpo de la función):**
```sql
select * into v_pagina from public.web_paginas where id = p_pagina_id for update;
-- ... check de tipo='destino' ...
if not v_pagina.ficha_destino_activa then raise exception ...; end if;
-- recién AHORA se lee web_secciones (hero/plan/texto/aviso)
```
`FOR UPDATE` bloquea la fila de `web_paginas` ANTES de mirar nada de `web_secciones`, y el check de
`ficha_destino_activa` se hace CON ese candado ya tomado (nunca antes). Dos llamadas para la MISMA
página que llegaran de verdad al mismo tiempo quedan serializadas ahí: la segunda no puede ni
siquiera empezar a leer `web_secciones` hasta que la primera termine (commit o rollback) — así que
cuando por fin lee, ya ve lo que la primera dejó escrito, y decide UPDATE (no INSERT) sobre esas
filas. Sin este candado, el patrón "leer si existe → insertar si no" de cada bloque (hero/plan/
texto/aviso) es un *check-then-act* clásico: dos llamadas que leyeran "no existe" al mismo tiempo
crearían DOS filas para el mismo `(pagina_id, tipo)`.

**Verificado en un entorno desechable (PGlite, cadena real 001-159 + la 359, nunca la base
conectada a producción):**
- `supabase/scripts/test_359_ficha_destino_comun.sql` (53 comprobaciones, A-N2): ACL, página
  `tipo='destino'` pero SIN activar rechazada por activación (no por datos, sección C) ANTES de
  activarla (sección D) para separar ambos motivos, ficha incompleta sin tocar nada, UPDATE vs
  INSERT según falte o no cada sección, estandarización de
  `hero.titulo`/`cta_texto`/`cta_url`/`incluye_titulo`/`no_incluye_titulo`, borrado del aviso al
  vaciarlo, página no-destino rechazada, la prueba de **atomicidad real** (un trigger temporal
  fuerza el fallo justo en el INSERT del aviso dentro de una llamada que TAMBIÉN cambia
  hero/texto; la llamada completa lanza y nada de esa llamada queda aplicado; una llamada normal
  justo después tiene éxito completo) — y la prueba de **concurrencia** (N1/N2, ver abajo).
- `supabase/scripts/test_359_piloto_cartagena_san_andres.sql` (19 comprobaciones, §11.3).
- Preflight/postcheck/rollback con el mismo patrón que el resto de migraciones (el postcheck
  verifica, leyendo `pg_proc.prosrc`, que el `FOR UPDATE` aparece ANTES del check de
  `ficha_destino_activa` y que ese check aparece ANTES de la primera lectura de `web_secciones` —
  la comprobación estructural de que el candado protege lo que debe proteger, en el orden
  correcto; el rollback se **niega** si alguna página sigue con `ficha_destino_activa=true`, igual
  criterio que `rollback_161`).
- Ciclo completo (preflight → migrar → postcheck → re-aplicar → postcheck → test → rollback
  protegido con datos → rollback sin datos → re-aplicar) corrido en PGlite: 10/10 OK.

**N1/N2 en PGlite (una sola conexión, no hay dos sesiones genuinamente paralelas — ver
`supabase/scripts/pglite_cadena/README.md`):**
- **N1 (por qué hace falta el candado):** reproduce la condición de carrera A MANO — fuera de la
  función, con las mismas sentencias "leer si existe → insertar si no" que harían dos sesiones sin
  candado, intercaladas por el propio script de prueba (lee A, lee B — ambas ven `NULL` — escribe
  A, escribe B) — sobre un destino YA ACTIVO con hero/plan/texto pero SIN ningún aviso previo (el
  escenario exacto del pedido). Resultado: efectivamente quedan DOS filas `tipo='aviso'` para la
  misma página — el bug que el candado existe para evitar.
- **N2 (la garantía real, con la función tal cual está, pero SIN dos sesiones de verdad):** llama
  la función REAL dos veces completas (cada una con hero/plan/texto/aviso propios y distinguibles)
  sobre la MISMA fixture, en los DOS órdenes posibles — A antes que B, y por separado B antes que
  A. En AMBOS órdenes: exactamente una fila por bloque (nunca dos) y el contenido final es
  ÍNTEGRAMENTE el de quien terminó último — nunca una mezcla de campos de las dos llamadas.

**Concurrencia GENUINA — dos sesiones PostgreSQL reales y separadas, sin Docker.** PGlite no basta
para ir más allá de N1/N2 (una sola conexión no puede retener un candado mientras otra sesión
intenta tomarlo de verdad). `supabase/scripts/concurrencia_real/concurrencia_359.mjs` + su
`README.md` resuelven esto con **`embedded-postgres`** (binario NATIVO de Postgres — no Docker, no
WASM — que el propio paquete de npm descarga para la plataforma, `@embedded-postgres/windows-x64`
en este equipo) arrancado como un proceso normal en un puerto local, con DOS conexiones `pg.Client`
separadas (sesión A y sesión B) sobre la MISMA fixture (destino activo, hero/plan/texto, sin aviso
previo): A toma el candado (`FOR UPDATE` explícito) y lo retiene con `pg_sleep(2)` dentro de su
propia transacción; B llama `guardar_ficha_destino` ~400ms después, mientras A sigue dormida con el
candado tomado.

**Resultado de la corrida real (2026-12-11), con los logs DEL PROPIO SERVIDOR Postgres como
evidencia — no una simulación:**
```
process 4984 still waiting for ShareLock on transaction 821 after 1009.701 ms
DETAIL:  Process holding the lock: 17216. Wait queue: 4984.
CONTEXT:  waiting for ShareLock on transaction 821 while locking tuple (0,1) in relation "web_paginas"
         SQL statement "select * from public.web_paginas where id = p_pagina_id for update"
         PL/pgSQL function guardar_ficha_destino(...) line 20 at SQL statement
...
process 4984 acquired ShareLock on transaction 821 after 1607.545 ms
```
Dos backends Postgres REALES (PIDs `4984` y `17216`), el gestor de candados del propio motor
bloqueando a uno hasta que el otro confirma — exactamente el mecanismo que la migración 359 da por
sentado. Al terminar ambas sesiones: exactamente 4 filas en `web_secciones` (una por bloque — hero/
plan/texto/aviso, nunca duplicada) y el contenido final es ÍNTEGRAMENTE el de la sesión que
confirmó al final (B) — nunca una mezcla de las dos llamadas. 6/6 comprobaciones en verde,
incluida la medición de que B quedó bloqueada ~1.7s (coherente con los ~1.6s que le faltaban a A
para terminar su `pg_sleep`), prueba de que el bloqueo fue real y no una casualidad de orden de
ejecución.
Igual que `pglite_cadena`: ni `embedded-postgres` ni `pg` son dependencia del repo — se instalan en
una carpeta temporal fuera de él (receta completa en el `README.md` de esa carpeta). Más pesado que
PGlite (baja/arranca un cluster real), así que se reserva para esta prueba puntual de concurrencia
— para preflight/postcheck/baterías de un solo cliente sigue siendo más simple `pglite_cadena`.

### 11.2 Vista previa EN VIVO (sin guardar) — `/vista-previa-destino`

Antes, el panel de vista previa de `DestinoForm` era un `<iframe src={previewSrc}>` apuntando a la
ruta pública REAL — solo mostraba lo último **guardado**, nunca los cambios en memoria del
formulario (el mismo límite que ya tenía `LienzoVivo` para su toggle móvil). Ahora:

- **`app/vista-previa-destino/`** (fuera de `/cms` a propósito, para NO heredar su `layout.tsx`
  — cabecera/nav que no deben aparecer dentro del iframe): `page.tsx` (Server Component, solo
  exige sesión, redirige a `/login` si no hay — nunca lee `web_paginas`/`web_secciones`) +
  `VistaPreviaDestinoClient.tsx` ("use client", CERO imports de Supabase/Server Actions). Escucha
  `message`, guarda lo recibido en estado y renderiza
  `<DestinoTemplate pagina={{titulo}} ficha={...} config={...} />` — la MISMA plantilla pública de
  §11, alimentada por el prop `ficha` directo. Al montar, avisa `{tipo: 'destino-preview-listo'}`
  a `window.parent`.
- **`DestinoForm.tsx`**: UN solo `<iframe>` (nunca se recarga al alternar escritorio/móvil — solo
  cambia su tamaño CSS, igual que un dispositivo real, así que alternar no reinicia la vista
  previa) apuntando a `/vista-previa-destino`. Cada vez que `ficha`/`pagina.titulo`/`config`
  cambian, le postea `{tipo: 'destino-preview-datos', titulo, ficha, config}`
  (`construirMensajePreview`, `lib/sitio/destinoFicha.ts` — mismo contrato en los dos lados, sin
  duplicarlo) SIEMPRE al iframe conocido por `ref` (`enviar()` no recibe ninguna ventana por
  parámetro); también responde al aviso de "listo" del hijo y al propio `onLoad` del iframe.
  Conserva un link aparte "Ver versión publicada ↗" (`previewSrc`, la ruta pública real) para
  comparar contra lo guardado.
- **Autorización MUTUA del `postMessage` (origen Y ventana emisora exacta, en los dos sentidos)**
  — `mensajeAutorizado(origenRecibido, origenEsperado, fuenteRecibida, fuenteEsperada)` en
  `lib/sitio/destinoFicha.ts` (pura, sin DOM; `fail-closed`: una `fuenteEsperada` nula/indefinida
  SIEMPRE rechaza):
  - El HIJO (`VistaPreviaDestinoClient`) solo acepta un mensaje de datos si
    `mensajeAutorizado(e.origin, location.origin, e.source, window.parent)` — es decir, viene del
    origen correcto Y es exactamente `window.parent` (el documento que lo embebe), nunca cualquier
    otra pestaña/ventana del mismo origen (ej. otra pestaña abierta en `/cms`) haciéndose pasar
    por el padre para cambiarle lo que muestra.
  - El PADRE (`DestinoForm`) solo reenvía el borrador ante un "listo" si
    `mensajeAutorizado(e.origin, location.origin, e.source, iframeRef.current?.contentWindow)` —
    viene del origen correcto Y es exactamente SU PROPIO iframe, nunca otra ventana del mismo
    origen pidiendo (con un "listo" falso) que se le mande el borrador sin guardar.
  - Antes de esto solo se validaba el origen (`e.origin === location.origin`) — suficiente contra
    otro SITIO, pero no contra otra pestaña/ventana propia en el MISMO sitio, que comparte
    origen. Verificado con la tabla de verdad completa en
    `pruebas/destinoFicha.test.ts` (acepta solo origen+ventana correctos; rechaza cualquier otra
    combinación, incluida "origen correcto pero otra ventana del mismo origen" — el caso que
    motiva el chequeo) y con guardas de cableado (`vistaPreviaDestinoSinEscritura.wiring.test.ts`,
    `destinoFormGuardadoWiring.test.ts`) que fallan si algún lado vuelve a comparar solo el origen,
    o si `enviar()` vuelve a aceptar una ventana por parámetro en vez de usar siempre la propia.
- **Por qué la URL pública nunca se adelanta**: por construcción — la vista previa no tiene NINGÚN
  camino para leer la base (guarda contra regresión:
  `vistaPreviaDestinoSinEscritura.wiring.test.ts`), y `guardarFichaDestino` solo se llama dentro
  del botón "Guardar" (guarda contra regresión: `destinoFormGuardadoWiring.test.ts`, escanea que
  ningún `useEffect` del archivo la llame). La ruta real (`[slug]/page.jsx` → `getPagina` → DB) es
  un camino de código totalmente aparte, verificado en vivo (lectura, sin escribir nada):
  Cartagena/San Andrés siguen mostrando su contenido real sin cambios, idéntico antes y después
  de este trabajo.

### 11.3 Activación por página (piloto) — `ficha_destino_activa`

`web_paginas.ficha_destino_activa` (boolean, default `false`, migración 359) decide, SOLO cuando
`tipo='destino'`, si esa página usa la ficha común (`DestinoTemplate`/`DestinoForm`) o sigue con
el lienzo libre de siempre — única fuente de verdad: `usaPlantillaDestino(tipo, activa)` en
`lib/sitio/destinoFicha.ts`, consumida por igual en `PaginaRenderer` (público, forma camelCase
`fichaDestinoActiva` de `lib/sitio/paginas.ts`) y en `CmsClient` (CMS, forma snake_case cruda de
la fila). Se activa desde "Ajustes de la página" en `PaginaEditor.tsx` (botón con ícono
`CheckCircle2`/`Circle`, nunca emoji) vía `activarFichaDestino` — instantáneo, sin pasar por
"Guardar página".

**Verificado en un entorno desechable** (`test_359_piloto_cartagena_san_andres.sql`, fixtures con
el contenido y el árbol REALES de producción al 2026-12-11, copiados por una consulta de solo
lectura — San Andrés orden 0, Cartagena orden 1, Santa Marta orden 2 bajo "Destinos Nacionales"):
activar el piloto en San Andrés y Cartagena deja slug/título/`parent_id`/orden/`en_menu`/SEO/
`imagen_portada` **idénticos** a antes de activar (incluido el link de Drive de `imagen_portada`
de San Andrés — un defecto preexistente ajeno a esta migración, que no se tocó); Santa Marta
(hermana, sin activar) sigue con el flag en `false` y su posición/contenido intactos — "conserva
la página actual"; el contenido real (los 13 ítems de "incluye" de San Andrés, los 5 de
Cartagena, los textos de actividades) sigue exacto; y se demuestra el bloque opcional con
contenido especial: San Andrés (con su propio "no incluye" real, la Tarjeta de entrada a la Isla)
gana un aviso que promueve esa misma condición a nota destacada, mientras Cartagena (estándar)
queda sin ninguno — el aviso aparece solo donde corresponde.

**La activación real de los dos pilotos en producción queda pendiente de que el dueño la
confirme** desde el CMS una vez desplegado el código — esta entrega no escribió nada en la base
conectada a producción (solo lecturas, para el inventario). Orden de despliegue obligatorio (igual
patrón documentado en el resto de `CLAUDE.md`): aplicar la migración 359 ANTES de desplegar este
código — `getPagina()` ahora selecciona `ficha_destino_activa`, y sin la columna esa consulta
fallaría y el sitio caería al fallback estático para TODAS las páginas de destino hasta que la
migración corra.

### Páginas que necesitan atención antes de extender esto al resto

- **Las 10 internacionales** (`mar-caribe`, `eeuu-canada`, `suramerica`, `centroamerica`,
  `paises-arabes`, `turquia`, `europa`, `africa`, `asia-oceania`, `cruceros`) solo tienen un
  `hero` vacío — abren bien (la plantilla omite Plan/Texto si no hay contenido), pero necesitan
  que alguien las llene con `DestinoForm` antes de ser páginas reales.
- **`huila-al-limite`**: su `plan.incluye` real tiene un párrafo largo pegado y partido línea por
  línea en varios ítems de la lista (en vez de bullets reales) — se conserva intacto (no se
  reescribe contenido ajeno en esta entrega) pero conviene limpiarlo a mano la próxima vez que se
  edite desde `DestinoForm`, antes de considerarlo "estándar".
- **`san-andres`**: es la única página con `imagen_portada` (miniatura del listado) y ese valor
  es un link de **vista** de Google Drive, no una imagen directa — el mismo problema ya
  documentado para Programas ("Portada por link de Google Drive no renderiza"). No se tocó (no
  es parte de la ficha de contenido, vive en `PaginaEditor`) — queda identificado para
  corregirlo subiendo el archivo real con `SubirArchivo` en vez de pegar el link de Drive.

## Enlaces cruzados

- Ninguno directo hoy — módulo autocontenido; el único cruce es con el motor de subida a
  Storage (mismo patrón que otros buckets del proyecto).
