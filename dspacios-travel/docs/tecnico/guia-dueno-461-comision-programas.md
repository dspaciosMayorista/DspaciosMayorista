# Guía de revisión del dueño · PR #461 · Comisión B2B de Programas (Netlify + base TEST)

> **ESTADO VIGENTE (lea esto primero):** el resumen único y autorizado de la entrega es [`pr461-resumen-liberacion.md`](./pr461-resumen-liberacion.md) (en inglés). **Orden de migraciones para TEST: …370 → 371 → 372 → 373 (ya pasaron sus postchecks en su TEST) → 374 (única pendiente: preflight → aplicar → postcheck, y recién después el código)** (cada una con su `preflight_…` antes y su `postcheck_…` después; las tres nuevas son **aditivas**, no tocan datos existentes y traen su `rollback_…` que se niega si ya hay datos). Esta guía conserva el historial por rondas: donde una frase de una ronda anterior contradiga a una posterior (por ejemplo «el aliado no puede elegir servicios» o «la asistencia por día se ignora»), **manda la ronda posterior** y la frase antigua queda como historia.

> Solo para la **base de revisión (TEST)** y su despliegue de **Netlify**. Todo lo que se crea es inventado y está marcado `[461]`
> (programas 46101–46109, aliados 46101/46102, correos `@t461.test`, contratos `DTM-946101`/`DTM-946102`). **Nunca en producción.**
> Esta guía **no borra nada** de lo que ya tiene TEST (sus 84 programas, 166 proveedores, cuentas y avance de revisión): la preparación
> solo inserta lo suyo y anota qué creó; la limpieza (al final) está separada y es explícitamente destructiva.
> Ya se probó con la app compilada, GoTrue real, PostgreSQL real y el formulario enviado desde el navegador (80/80 comprobaciones, ver
> `docs/tecnico/evidencia-461/`). Esta guía es para que usted lo vea con sus ojos en Netlify.

## 0. Requisitos previos (todos, antes de empezar)

| # | Requisito | Cómo comprobarlo |
|---|---|---|
| 1 | La base TEST ya tiene las migraciones anteriores (incluidas las de la consolidación 340/343). **No se vuelven a correr.** La 355 del repositorio es la original, sin cambios. | — |
| 2 | Usted tiene un usuario con acceso al editor SQL de TEST (no de producción). | Confirme el nombre del proyecto en el panel de Supabase antes de pegar nada. |
| 3 | El despliegue de Netlify que va a usar apunta a **la base TEST** (variables `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` de TEST) y se construyó de la rama de esta corrección. | En Netlify → Deploys: el commit del despliegue es el de la rama; en el sitio, el menú muestra la agencia «Mayorista». |
| 4 | El **código se despliega al final** (después de las migraciones y de la sección 2). | — |

## 1. Orden exacto de las migraciones (NO «aplicar todo hasta la 361»)

La migración **355 no se modificó** (es la del PR, tal cual). Para bases como la suya, que ya tienen los avisos de la consolidación 340/343, la 355 original
**fallaría** (o borraría esos tipos de aviso), así que existe un camino alterno que la sustituye: el **bootstrap** `supabase/scripts/bootstrap_355_conserva_avisos.sql`
(mismos objetos que la 355; solo cambia cómo trata los tipos de aviso: los conserva todos y no toca ningún aviso).

En cada paso: pegue primero la consulta de **solo lectura** `preflight_…` (supabase/scripts/) y mire la última fila, «VEREDICTO GLOBAL».
Aplique solo lo que ese veredicto indique y verifique con su `postcheck_…`. Si un preflight dice «YA APLICADA», se omite ese paso.

| Paso | Consulta previa | Si el veredicto dice… | Aplicar | Verificar (debe decir) |
|---|---|---|---|---|
| 1a | `preflight_355_programa_comision_b2b.sql` | `LISTA PARA APLICAR: usar la 355 ORIGINAL` | `migrations/20260601000355_programa_comision_b2b.sql` | `postcheck_355…` → `CORRECTA` |
| 1b | (la misma consulta) | `LISTA PARA APLICAR: USAR bootstrap_355_conserva_avisos.sql…` | **`scripts/bootstrap_355_conserva_avisos.sql` EN LUGAR de la 355** (no corra el archivo 355) | `postcheck_355…` → `CORRECTA` |
| 1c | (la misma consulta) | `YA APLICADA` | nada (siga al paso 2; el paso 4 revisa los avisos) | — |
| 1d | (la misma consulta) | `NO APLICAR` | nada: deténgase y avise | — |
| 2 | `preflight_360_programa_matriz_pvp_proveedor.sql` | `LISTA PARA APLICAR` | `migrations/20260601000360_programa_matriz_pvp_proveedor.sql` | `postcheck_360…` → correcto |
| 3 | `preflight_361_programa_comision_b2b_actor_base.sql` | `LISTA PARA APLICAR` | `migrations/20260601000361_programa_comision_b2b_actor_base.sql` | `postcheck_361…` → `CORRECTA` |
| 4 | `preflight_362_avisos_tipo_check_union.sql` | `APLICAR LA 362` (con `NO NECESARIA` se omite) | `migrations/20260601000362_avisos_tipo_check_union.sql` | `postcheck_362…` → `362 CORRECTA` |
| 5 | `preflight_363_revertir_contrato_incompleto_guardas.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000363_revertir_contrato_incompleto_guardas.sql` | `postcheck_363…` → `363 CORRECTA` |
| 6 | `preflight_364_programa_salidas_pvp_proveedor.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000364_programa_salidas_pvp_proveedor.sql` | `postcheck_364…` → `364 CORRECTA` |
| 7 | `preflight_365_programa_hotel_vigencia_pvp_proveedor.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000365_programa_hotel_vigencia_pvp_proveedor.sql` | `postcheck_365…` → `365 CORRECTA` |
| 8 | `preflight_366_programa_pvp_proveedor_conserva_tarifas.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000366_programa_pvp_proveedor_conserva_tarifas.sql` | `postcheck_366…` → `366 CORRECTA` |
| 9 | `preflight_367_programa_servicios_adicionales.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000367_programa_servicios_adicionales.sql` | `postcheck_367…` → `367 CORRECTA` |
| 10 | `preflight_368_programa_guardar_servicios_atomico.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000368_programa_guardar_servicios_atomico.sql` | `postcheck_368…` → `368 CORRECTA` |
| 11 | `preflight_369_programa_servicios_participacion_aliado.sql` | `LISTA PARA APLICAR` (con `YA APLICADA` se omite) | `migrations/20260601000369_programa_servicios_participacion_aliado.sql` | `postcheck_369…` → `369 CORRECTA` |

Qué esperar en TEST: como ya tiene `cotizacion_publica` y `compra_por_vencer`, el preflight 355 mostrará en la fila 7 esos dos tipos y el veredicto pedirá el **bootstrap** (paso 1b).
Con el bootstrap el paso 4 dirá `NO NECESARIA`. El paso 4 solo hace falta si la 355 original ya se aplicó antes en esa base, o si más tarde se aplica de nuevo 340/343 (repítalo entonces).
El bootstrap se niega solo (sin cambiar nada) si la 355 ya está aplicada. Las migraciones 340–352 no se tocan ni se repiten. El código de Netlify va **al final**, después de la sección 2.
**Paso 5 (migración 363, ronda 5):** corrige que, si la reserva falla DESPUÉS de crear el contrato (p. ej. un dato de pasajero), el deshacer automático también fallaba y dejaba el contrato «a medias». Es independiente de 355/360/361/362; aplíquela **antes** de desplegar el código. Con la 363 una reserva que falla no deja contrato, comisión ni obligación; sin ella, la pantalla ahora bloquea el reenvío (para no duplicar) y le indica el número del contrato a revisar en Contratos.

**Pasos 6 y 7 (migraciones 364 y 365, ronda 6):** habilitan «Precio de venta del proveedor» en las otras dos estructuras de precio de un programa: **por salida/fecha** (364) y **por hotel y vigencia, con noches adicionales** (365). Son **aditivas** (columnas nuevas y una función nueva; ninguna fila existente cambia), requieren la 360 y se aplican **en este orden: 364 → 365, con el código desplegado DESPUÉS**. Un programa que ya existe sigue exactamente como está (modalidad «Neto del proveedor») hasta que usted lo cambie a propósito. Cada una trae su `rollback_…` (se niega a correr si algún programa ya usa la modalidad nueva, para no perder datos).

**Paso 8 (migración 366, ronda 7):** corrige que, al cambiar un programa entre «Neto del proveedor» y «Precio de venta del proveedor», la base de datos **borraba** el otro juego de tarifas. Con la 366 ambos juegos (netos y precios de venta, en categorías, salidas, y hoteles con sus noches adicionales) se **conservan por separado** y solo se usa el de la modalidad elegida. Es **aditiva** (redefine tres funciones con las mismas firmas; no cambia ninguna fila existente), requiere la 360, la 364 y la 365, y se aplica **después de ellas y antes de desplegar el código**: orden **364 → 365 → 366 → código**. Trae `preflight_366…` (esperado `LISTA PARA APLICAR`), `postcheck_366…` (esperado `366 CORRECTA`) y `rollback_366…`. Sin la 366 el código nuevo seguiría funcionando, pero al guardar se perderían las tarifas de la otra modalidad.

**Documento del cliente (ronda 7):** el documento siempre muestra **UN solo ítem «Paquete Turístico…»**, aunque haya varias tarifas de adulto: dentro del ítem se lista cada tarifa con su cantidad de pasajeros («2 × $1.000.000», «1 × $1.300.000»), los adultos y niños se cuentan **una sola vez** y el total es exacto. Cuando una sola tarifa no puede representar la venta (servicios, noches adicionales con tarifas distintas, etc.) el ítem muestra «—» y el total exacto con una nota; nunca se inventan promedios. Si un contrato tiene datos inválidos, el documento muestra un **aviso** («No se pudo presentar el detalle del paquete… Revise el contrato…») en lugar de filas técnicas o servicios con precio.

**Pasos 9, 10 y 11 (migraciones 367, 368 y 369, rondas 8 y 9):** habilitan los **servicios adicionales de un programa** (asistencia médica de OTRO proveedor y demás servicios del catálogo) con las reglas que usted confirmó. Las tres son **aditivas** (una tabla nueva, funciones nuevas y cuatro columnas nuevas en `aliados_b2b`; ninguna fila existente cambia) y se aplican **en este orden, antes de desplegar el código**: **364 → 365 → 366 → 367 → 368 → 369 → código**.
* **367**: la tabla `programa_servicios` (qué servicios tiene cada programa y su origen). Su columna `pct_mk` queda como **margen provisional anterior: se conserva sin tocar y ya no se usa**. Trae `rollback_367…` (se niega si algún programa ya tiene servicios).
* **368**: el guardado de la configuración de servicios es **atómico, autorizado y serializado por programa** (todo se guarda o nada; dos personas guardando a la vez no se mezclan) y las escrituras directas a la tabla quedan cerradas. Trae `rollback_368…`.
* **369**: guarda la comisión del aliado con **sus dos componentes y sus dos bases** (comisión del programa + participación en la ganancia de los servicios) y quita la exigencia de un margen por servicio. Las funciones de la 361 siguen funcionando para el código anterior. Trae `rollback_369…`, que **se niega a correr si ya hay una comisión con componentes registrados** (para no perder datos). Sin la 368/369 el código nuevo no funciona con servicios: aplique las dos antes de desplegar.

**Servicios adicionales — reglas que usted confirmó y cómo revisarlas:**
* **Todo porcentaje de venta es MARGEN** (venta = costo ÷ (1 − margen)), incluido el fee bancario.
* El «Precio de venta del proveedor» es el precio del **programa base** y **no cambia** por agregar un servicio. Cada servicio se vende con el **MK del propio programa** (y su fee bancario) — **ya no hay margen por servicio ni por programa**; el margen provisional que había guardado se conserva pero no se usa (el editor lo avisa).
* En el editor del programa, pestaña **«Servicios adicionales»**: elija servicios del catálogo y el **origen** (Opcional: lo elige el comprador · Obligatorio: se agrega siempre · **Ya incluido en el precio base**: no se cobra aparte y evita el doble cobro). Precio, cobertura por pasajero, vigencias, moneda y proveedor salen del catálogo de servicios.
* **Comisión del aliado = comisión base del programa (sin cambios) + 50 % de la GANANCIA del servicio.** Ejemplo exacto suyo: costo 100.000, margen 20 % → se vende en 125.000, ganancia 25.000, aliado 12.500 y agencia 12.500. Se suman 125.000 al total y 12.500 a la comisión del aliado (comisión del programa 100.000 + 12.500 = **112.500**). En **NETO** esa comisión se descuenta del precio (el comprador paga 2.625.000 − 112.500 = **2.512.500**); en **PVP** queda **pendiente**. La obligación con el proveedor del servicio sigue siendo su costo (**100.000**). El porcentaje de comisión del proveedor del programa **no** se aplica al servicio. Las dos bases no se mezclan: la del programa es la base comisionable del proveedor; la del servicio es su ganancia.
* Cada servicio genera **su propia obligación con SU proveedor** (la asistencia en el costo de asistencia, los tours/otros en el costo receptivo) y se suma al total a pagar.
* Si el programa es NETO (como siempre) y su asistencia por día ya va dentro del precio, el sistema no deja agregar otra asistencia (doble cobro). En «Precio de venta del proveedor» NADA se deduce de la modalidad: si la asistencia ya va incluida, márquela como «Ya incluido en el precio base».
* **Monedas:** se usa el flujo establecido (TRM de costos provisional al generar el contrato; la utilidad final sigue a los pagos reales a proveedores y a los recaudos reales en COP, ver `carrito-cxp-usd-236.md`). Un servicio en otra moneda que el programa **se rechaza** con un mensaje claro: no existe una regla de conversión definida y el sistema no la inventó.
* **Fee bancario (confirmado por usted):** ganancia del servicio = **precio de venta redondeado − costo del proveedor − fee bancario** (fee = venta redondeada × el fee del programa). El excedente del redondeo **es ganancia** y el aliado recibe el 50 %. Ejemplo exacto: costo 100.000, MK 20 %, fee 5 % → la venta se redondea a **132.000**, fee **6.600**, ganancia **25.400**, aliado **12.700**. El precio base del proveedor y su comisión **no cambian** por el fee. El redondeo del aliado se hace **una sola vez sobre la ganancia total** de los servicios (COP al peso, USD al centavo, mitad hacia arriba): con dos servicios en USD de ganancia 15,05 y 5,15 el aliado recibe 10,10 (no 10,11).
* **Cómo probar el fee en TEST** (sin tocar sus datos): en un programa con fee bancario 5 % y MK 20 %, reserve 1 doble + 1 niño como agencia en NETO con el «Servicio ejemplo» de 100.000. Debe verse: venta del servicio 132.000, total 2.632.000 (con base 2.500.000), comisión 100.000 + 12.700 = 112.700, el comprador paga 2.519.300, obligación con el proveedor del servicio 100.000. En USD, una asistencia de costo 60 se vende en USD 79 (fee 3,95, ganancia 15,05) y el aliado recibe USD 7,53.
* El documento del cliente sigue mostrando **UN solo ítem «Paquete Turístico…»** con el total exacto; los servicios se describen como incluidos, **sin precio propio** ni filas de redondeo.
* **«Asistencia Médica» en el resumen del documento:** ahora coincide con lo que se guardó al reservar. Dice **Sí** si la reserva agregó una asistencia o si la asistencia va **incluida en el precio base** (fila «Ya incluido en el precio base», o la asistencia por día de un programa de neto); dice **No** si no hay asistencia (un tour no cuenta como asistencia). **Los contratos anteriores no se tocan ni se deducen del catálogo de hoy**: uno sin el dato guardado seguirá diciendo «No»; si quiere corregir contratos históricos, eso se decide aparte y con registro.
* **Condiciones de pago en el celular:** la tabla ya no esconde «Condición» ni «Pago mínimo» a la derecha: las tres columnas caben en pantallas de 390 px (el nombre largo del componente se parte en líneas; el monto mínimo no se parte). La impresión/PDF sigue completa.
* Cómo probarlo en TEST (sin tocar sus datos): configure en un programa el servicio «Servicio ejemplo» de 100.000 (opcional); reserve 1 doble + 1 niño como agencia en NETO marcándolo. Debe verse: total 2.625.000 (si el precio base es 2.500.000), comisión 112.500 (100.000 + 12.500), el comprador paga 2.512.500, obligación con el proveedor del servicio 100.000. Con un freelance en PVP: se cobra 2.625.000 y 112.500 quedan pendientes.

**Cuentas de revisión del portal (agencia y freelance):** el script `supabase/scripts/cuentas_portal_revision_461.sql` crea dos cuentas SOLO si no existen, enlazadas a los aliados sintéticos ya sembrados (46101 «[461] Agencia Aurora» y 46102 «[461] Freelance Brisa»): `agencia.461@t461.test` y `freelance.461@t461.test`, contraseña de revisión **`Prueba461!`** (solo se escribe al CREAR la cuenta). **No recrea cuentas, no reinicia contraseñas y no toca ninguna cuenta ni dato existente**; ejecutarlo dos veces es seguro (la segunda dice «EXISTE»). Alcance observado del portal con estas cuentas: entran por `/login` al portal, ven inicio, cotizaciones, ventas, cartera y documentos y las páginas informativas de cada programa (en estos programas dicen «No hay comisión B2B configurada…»); **no pueden reservar un programa ni elegir servicios** (eso es del personal interno). No se afirma ningún flujo de autoservicio de programas en el portal.


## 2. Inicializar los datos de revisión (no destructivo)

1. Abra `supabase/scripts/seed_461_comision_programa.sql`. **Decida las cuentas** en la línea marcada `► ¿Crear las 3 cuentas sintéticas?`:
   * `'on'` (por defecto): crea 3 cuentas nuevas (tabla del punto 3). Si ya existe alguna `@t461.test`, el script se detiene sin escribir nada.
   * `'off'`: no crea ninguna cuenta; usted opera con **su propia cuenta de revisión** (rol operaciones, gerencia o superadmin, agencia mayorista).
2. Pegue el script completo en el editor SQL de TEST. Si algo choca con datos existentes, termina con el mensaje **COLISIONES** y la lista; **no escribe nada**.
   Si ya se había inicializado, dice «YA INICIALIZADA» y no cambia nada.
3. Pegue `supabase/scripts/verificar_seed_461.sql`. La última fila debe decir **`SEMILLA ÍNTEGRA`** (controles: cuentas, aliados, los 9 programas con
   sus tarifas exactas, itinerarios, comisiones recalculadas, contratos de referencia, registro de lo creado y migración 361). Si dice `SEMILLA CON PROBLEMAS`, no siga: avise.

Los programas `[461]` quedan **sin publicar**: no aparecen en el tarifario público; se entra por **Reservar → Programas**.

## 3. Cuenta y datos

| Dato | Valor |
|---|---|
| Usuario principal | `operaciones.461@t461.test` (rol operaciones, agencia **mayorista**) |
| Contraseña de revisión | `Prueba461!` (comprobada con el GoTrue real en local; en el Auth hospedado de Supabase **no se comprobó**) |
| Quien recibe el aviso interno | `gerencia.461@t461.test` (gerencia mayorista) |
| Caso de aislamiento | `admin.min.461@t461.test` (administración **minorista**: no debe poder reservar programas de mayorista) |
| Aliados del catálogo | **[461] Agencia Aurora** (agencia) · **[461] Freelance Brisa** (freelance) |

Si no puede iniciar sesión con la contraseña (Auth hospedado), haga esto sin borrar nada: en el panel de Supabase → Authentication → Users, **cree** el usuario
(o use el suyo) y, en el editor SQL, deje su fila de `usuarios` así (reemplace el correo): 
`update public.usuarios set rol = 'operaciones', tenant = 'mayorista', activo = true where email = 'SU_CORREO';`

## 4. Cómo se hace cada caso (igual para todos)

En el sitio de Netlify, inicie sesión → menú **Reservar → Programas →** el programa `[461]` (o la ruta `/dashboard/reservar/programa/<id>`).
Salida **«Marzo 2027 — 15 de mar de 2027»** (debe decir **15**, no 14). En las matrices: categoría **[461] Estándar** y fecha de salida **15/03/2027**.
**1 habitación Doble** (= 2 pasajeros). Cliente: tipo y número de documento, nombres, apellidos, teléfono, email. **Pasajeros**: nombres, apellidos, tipo y número de
documento, fecha de nacimiento (adultos), nacionalidad. **Tipo de venta**: Agencia o Freelance → el aliado `[461]` → **PVP** o **NETO**.
Mire el panel «Venta B2B asistida»: la fila **«Comisión efectiva del programa (10 % del proveedor × 50 % de participación B2B)» = 5 %** y el recuadro verde
«Tu comisión por este programa es de …». Luego **Generar reserva**: la pantalla abre la ficha del contrato.

Bajo el selector de la agencia debe leerse: *«En Programas la comisión sale del porcentaje del proveedor y la participación B2B del programa, no del porcentaje del aliado.»*
(ya no aparece «Comisión 1200 %» ni «Porcentaje propio del aliado 5 %»).

*Costo proveedor* = obligación con el proveedor (en la ficha: «Obligaciones previstas — aún no exigibles», queda **prevista** hasta confirmar el contrato). *Cliente paga* = precio de venta del contrato.

| # | Programa (id) | Tarifas configuradas (por persona) | Aliado · modo | Comisión esperada | Costo proveedor | Cliente paga |
|---|---|---|---|---|---|---|
| 1 | **[461] P1 · COP salida, 10 % proveedor** (46101) | Tarifa proveedor 1.000.000, impuesto 100.000 (base 900.000), neto 910.000, markup 20 % | Agencia Aurora · **PVP** | **$ 90.000** (base 1.800.000 × 10 % × 0,5) | $ 1.820.000 | $ 2.276.000 |
| 2 | P1 (46101) | igual | Freelance Brisa · **NETO** | $ 90.000 (queda pagada/descontada) | $ 1.820.000 | **$ 2.186.000** |
| 3 | P1 (46101) | igual | Agencia Aurora · NETO / Freelance Brisa · PVP | $ 90.000 | $ 1.820.000 | $ 2.186.000 / $ 2.276.000 |
| 4 | **[461] P2 · USD salida, 10 % proveedor** (46102) | Tarifa USD 500, impuesto USD 50 (base 450), neto 455, markup 20 % | Agencia Aurora · **NETO** | **USD 45,00** (base USD 900) | USD 910,00 | **USD 1.093,00** (PVP: USD 1.138,00) |
| 5 | **[461] P3 · COP salida, 0 % explícito** (46103) | Tarifa 1.000.000 = neto, regla «ninguno», 0 % | Agencia Aurora · PVP | **$ 0**, **sin aviso** | $ 2.000.000 | $ 2.500.000 |
| 6 | **[461] P8 · COP matriz PVP del proveedor, 10 %** (46108) | Celda doble **PVP del proveedor 1.000.000** (se publica tal cual), regla «ninguno» | Agencia Aurora · PVP / Freelance Brisa · NETO | **$ 100.000** (base 2.000.000) | $ 1.800.000 | $ 2.000.000 / **$ 1.900.000** |
| 7 | **[461] P9 · USD matriz PVP del proveedor, 10 %** (46109) | Celda doble PVP proveedor USD 500 | Agencia Aurora · NETO | USD 50,00 | USD 900,00 | **USD 950,00** |
| 8 | **[461] P6 · COP matriz de neto, sin %** (46106) | Matriz histórica: neto 800.000, % del proveedor vacío | Freelance Brisa · PVP | **$ 0** con aviso interno | $ 1.600.000 | $ 2.000.000 |
| 9 | P1 (46101) | igual que 1 | **Interno** (sin aliado) | sin comisión B2B, sin fila de comisión | $ 1.820.000 | $ 2.276.000 |

Qué comprobar en cada caso: (a) el panel y el recuadro muestran lo de la tabla; (b) tras generar, la ficha muestra el precio de la tabla y «Viaje 15 de marzo de 2027»;
(c) en la pestaña **Comisiones** del contrato, la comisión figura con **base del proveedor** (1.800.000 en el caso 1), **no** el precio de venta (con el precio marcado saldrían 113.800: ese es el error que se evita);
(d) en NETO la comisión queda **descontada/pagada**, en PVP **pendiente**; (e) caso 8: el personal de `gerencia.461@t461.test` recibe el aviso «configura la comisión del proveedor» y el aliado **no** ve nada de eso;
(f) en el celular (o ventana angosta) no hay desplazamiento horizontal del formulario.

## 5. Casos que deben RECHAZARSE (no se crea contrato ni se gasta número)

| # | Programa | Configuración | Qué hacer | Debe pasar |
|---|---|---|---|---|
| R1 | **[461] P4 · proveedor SIN configurar** (46104) | regla inactiva y % vacío | Agencia Aurora · PVP | «Configura la comisión del proveedor para este programa.» |
| R2 | **[461] P5 · 10 % SIN tarifa de proveedor** (46105) | % = 10 pero la doble solo trae neto | Agencia Aurora · PVP | «No hay una base comisionable verificable del proveedor… carga la tarifa del proveedor o configura 0 %…». Antes de esta corrección se generaba el contrato con comisión $ 0 sin avisar. |
| R3 | **[461] P7 · matriz de neto con 10 % sin evidencia** (46107) | matriz histórica con 10 % | Freelance Brisa · PVP | el mismo aviso de base verificable |

En pantalla aparece «No se pueden mostrar los términos todavía: …» y, si insiste en **Generar reserva**, el mismo mensaje en rojo y se queda en el formulario.
Compruebe en **Contratos** que no apareció un contrato nuevo.

### Caso con niño (matriz «Precio de venta del proveedor») — corrección de la ronda 4
Si ya tiene su programa de matriz «Precio de venta del proveedor» con regla «base = tarifa − 20 %», proveedor 10 %, participación B2B 50 %, doble 1.000.000 y niño 500.000, reserve **1 habitación doble + 1 niño** (RC/TI para el niño) como Agencia/Freelance. En el panel de términos debe verse:
**PVP $ 2.500.000 · Monto no comisionable (todos los pasajeros) $ 500.000 · Base comisionable $ 2.000.000 · Comisión $ 100.000 · Total exigible (NETO) $ 2.400.000** (en PVP el total es $ 2.500.000 y la misma comisión queda pendiente).
Después de generar: la comisión B2B del contrato es $ 100.000, la base guardada $ 2.000.000 y la obligación con el proveedor $ 2.300.000. No hay migración nueva y la semilla no cambia: use su propio programa (no se agregó nada a sus datos de TEST). Antes de esta corrección la base era $ 1.600.000 (sin el niño) y la comisión $ 80.000.

### Ronda 6 — «Precio de venta del proveedor» en las TRES estructuras (categoría, salida, hotel y vigencia)
Lo que se agregó: en el editor de un programa (**Montaje de producto → Programas → su programa**) el campo **«Precio que da el proveedor»** (en «Hoteles y precios» / «Salidas y precios» / «Hoteles y vigencias») permite elegir **Neto del proveedor** (como siempre) o **Precio de venta del proveedor**.
En precio de venta, lo que usted escribe **ES el precio al cliente** (no se le suma markup, fee bancario ni asistencia) y de él salen: **base comisionable** (tarifa completa · tarifa − % · tarifa − monto fijo), **comisión del proveedor** (% que usted escribe; **0 explícito** si no paga), **lo que se le paga al proveedor** (precio − comisión) y la **comisión B2B** (base × % del proveedor × participación). **No** es la casilla de salidas «El proveedor da tarifa comisionable» (esa sigue igual y se apaga sola al elegir precio de venta).
**Importante al guardar (corregido en la ronda 7, migración 366):** los netos del proveedor y los precios de venta se **conservan por separado**. Cambiar de modalidad **no borra ninguno**; el programa solo usa el juego de la modalidad elegida. Si vuelve a «Neto» sus netos siguen ahí, y si vuelve a «Precio de venta» también.

Cómo revisarlo (use **sus propios programas de prueba**, no los de la semilla): para cada estructura —(a) cree un programa nuevo o (b) edite uno existente—, elija «Precio de venta del proveedor», regla «tarifa − 20 %», comisión 10 %, participación B2B 50 %, y cargue doble 1.000.000 y niño 500.000; guarde, **recargue la página** y compruebe que todo quedó; luego reserve **1 doble + 1 niño**:

| Estructura | Qué cargar | PVP | No comisionable | Base | Comisión proveedor | Obligación con el proveedor | Comisión B2B | NETO |
|---|---|---|---|---|---|---|---|---|
| Categoría / Salida / Hotel (sin noches extra) | doble 1.000.000 · niño 500.000 | 2.500.000 | 500.000 | 2.000.000 | 200.000 | 2.300.000 | 100.000 | 2.400.000 |
| Hotel + vigencia, **2 noches adicionales por persona** | noche: doble 100.000 · niño 50.000 | 3.000.000 | 600.000 | 2.400.000 | 240.000 | 2.760.000 | 120.000 | 2.880.000 |
| Hotel + vigencia, 2 noches **por habitación** (el menor va incluido) | noche: doble 300.000 | 3.100.000 | 620.000 | 2.480.000 | 248.000 | 2.852.000 | 124.000 | 2.976.000 |

Entradas en el **primer y el último día** de una vigencia deben funcionar; una entrada fuera de toda vigencia, o una noche adicional que caiga donde no hay tarifa de noche, **se rechaza** con el aviso «No hay tarifa de noche adicional… para el DD/MM/AAAA» (no se crea contrato ni se gasta número). Cada noche usa la tarifa de **su propia fecha** (si cruza a otra vigencia, se cobra la de esa vigencia).

**Documento del cliente** (contrato `/contrato/…`, enlace público `/c/…`, impresión y PDF): UN solo ítem «Paquete Turístico …» con adultos, niños y sus tarifas en la misma fila (en NETO, 960.000 y 480.000; con noches adicionales, 1.152.000 y 576.000). Las noches adicionales **forman parte del paquete: el documento no muestra su precio**, ni el de los servicios incluidos, ni filas por habitación o categoría, ni «Ajuste por redondeo». Las tarifas NETO por persona solo se muestran cuando se pueden **demostrar contra la base y la comisión guardadas** (la comisión se reparte por la **base comisionable** de cada clase, no en proporción al PVP); si no, el documento muestra una sola fila con el **total exacto** y la nota «no se detallan tarifas por persona».

**(HISTORIA — alcance de la ronda 6; desde la ronda 12 el aliado SÍ puede COTIZAR un Programa con servicios opcionales en su portal y solicitar el contrato; el contrato lo sigue creando el personal interno)** **Quién puede reservar estos programas (alcance de esta entrega):** el **personal interno** desde **Reservar → Programas** (incluye contratos «asistidos» a nombre de una agencia o freelance, en PVP o NETO). **No** se amplió ni se verificó: la **vista previa de comisión del portal de aliados** (`/portal/b2b/programas/…`) **no calcula programas por hotel y vigencia** (solo categoría y salida; en hotel no muestra comisión) y el aliado **no reserva por su cuenta** programas; el carrito/checkout del tarifario y las cotizaciones manuales no procesan Programas.

**Casos que se rechazan a propósito (no se inventa una tarifa ni una base):**
* Regla «tarifa − monto fijo» **con noches adicionales**: el monto guardado es por persona de la estancia incluida; no existe un monto por noche → no hay base verificable → una reserva B2B con % del proveedor > 0 se **rechaza** (con 0 % explícito, pasa y la comisión es 0).
* Noches de un hotel con **otro proveedor** (el hotel tiene su propio proveedor): no hay un % de comisión guardado para ese proveedor → esas noches no se comisionan, no hay base verificable y se rechaza igual la reserva B2B con % > 0.
* Programa sin % de comisión del proveedor guardado: el guardado en salidas y hotel **exige** el % (0 si no paga).

### Ronda 10 — fee bancario sobre el precio del proveedor, asistencia por día y la migración 370

* **Migración 370 (nueva, ANTES del código):** `20260601000370_programa_servicios_service_role.sql` (solo `grant select` sobre `programa_servicios` para `service_role`). Verifique con `postcheck_370_programa_servicios_service_role.sql` → «370 CORRECTA». Sin ella, en una base donde `service_role` no recibe permisos por defecto, la vista previa de términos B2B y la reserva se detienen con «No se pudo leer la configuración de servicios adicionales…» (falla cerrado).
* **Fee bancario en «Precio de venta del proveedor»:** el fee es MARGEN sobre lo que paga el cliente por el precio del proveedor. Ejemplo: USD 200 con fee 5 % → 200 ÷ 0,95 = 210,53 → **USD 211** por persona. El MK del programa **no** se aplica a ese componente. La base comisionable, la comisión del proveedor y lo que se le paga al proveedor salen del precio **original** (200), no de 211.
* **Asistencia por día (pestaña General):** con «Precio de venta del proveedor» se suma como un servicio más: costo = valor por persona y día × días de cobertura × personas que pagan (los infantes no pagan); venta = costo ÷ (1 − MK) ÷ (1 − fee), redondeada hacia arriba una sola vez; **su propia obligación con el proveedor de asistencia del programa** (por ejemplo ASSISTI); el aliado gana además el 50 % de **esa** ganancia (después del fee). Una noche adicional suma un día de cobertura. La unidad de cobro del hotel (persona o habitación) no cambia la cobertura. Si el programa ya trae una asistencia «Ya incluida en el precio base» o una asistencia obligatoria, la de por día **no** se suma.
* **Cómo probarlo en TEST (sin tocar sus datos):** en un programa «Por salida» con precio del proveedor 200, fee 3 %, MK 20 % y asistencia 2/día, reserve 2 adultos: debe cobrar USD 430 (2 × 207 + asistencia 16). En la calculadora de precio del editor (programas por hotel) verá la venta de la asistencia y el **desglose conciliado** (precio del proveedor + fee + redondeo + asistencia = total).
* **Fee en «General» y en la calculadora:** ambos leen el mismo valor guardado; si cambia el fee, pulse «Guardar cabecera» y la calculadora usa el nuevo valor (con o sin recargar). La reserva usa también ese valor guardado.

## 6. Lo que NO debe cambiar
* **DTM-946101** (contrato de programa, comisión $ 90.000) y **DTM-946102** (contrato de paquete, comisión general 12 % = $ 360.000): ábralos antes y después; deben verse idénticos. Las comisiones de paquetes/tarifario no se tocan.
* Programas en B2C (interno): sin comisión (caso 9).
* Sus 84 programas, 166 proveedores, cuentas y avance de revisión: la preparación no los toca; los 83 programas importados (y los seis sin publicar por bloqueos en cuarentena) quedan como están.

## 7. Limpieza (opcional, SEPARADA y destructiva) — `supabase/scripts/limpiar_seed_461.sql`
Un nombre igual **no** prueba que algo sea de la semilla. La limpieza solo borra lo que se **prueba** propio:
* las filas que la semilla **registró** (`seed_461_registro`): los 9 programas, los 2 contratos de referencia, sus 2 aliados y su proveedor, y lo que cuelga de esos programas;
* los contratos que usted generó reservando esos programas **con aliado** (el contrato guarda en su comisión B2B el id del programa `[461]`): se borran con su comisión, CxP, obligaciones y pasajeros;
* las cuentas sintéticas, **solo** si usted cambia `borrar_cuentas` a `'on'` (y solo las registradas).

**No borra** (los lista como **AMBIGUOS** y los deja intactos, con todo su dinero): cualquier contrato que solo *se parezca* (mismo nombre de programa en el plan, cliente «[461]…») pero no tenga esa
procedencia — por ejemplo la reserva **interna B2C** del caso 9 (no genera comisión, así que no deja rastro por id). Si quiere borrarlos, hágalo usted a mano. Un contrato así con cliente «[461]…» también
hace que volver a inicializar la semilla se detenga por colisión (no lo pisa). Un aliado o proveedor de la semilla que algo ajeno siga usando se **conserva** (lo lista).

1. Péguelo tal cual: modo **SIMULACIÓN** (no cambia nada). En «Mensajes» (NOTICE) muestra: contratos **PROPIOS**, contratos **AMBIGUOS** y qué filas borraría por tabla, y qué se conserva.
2. Si la lista de PROPIOS es exactamente lo suyo, cambie `seed461.ejecutar` a `'on'` y péguelo otra vez.
3. Si la base no tiene registro, se niega y no borra nada.

## 8. Límites honestos
* **Ronda 6:** las corridas con navegador real (editores en las 3 estructuras, programa nuevo y existente, recarga, vista previa, reserva, documento a 3 anchos, impresión y PDF) se hicieron con la app compilada, GoTrue real y PostgreSQL real **locales y con datos sintéticos**; no contra TEST ni producción. La identidad fiscal de la agencia (razón social, NIT y **RNT**) del documento se completó con datos sintéticos solo en la copia desechable: **en la base que se usó de plantilla la agencia mayorista no tiene RNT cargado y el documento del cliente no se genera hasta que se cargue en «Datos de la agencia»** (regla #49, no es de esta entrega; compruebe el suyo).
* El inicio de sesión con `Prueba461!` se comprobó con el GoTrue real **local**; en el Auth hospedado de Supabase no (use la alternativa del punto 3).
* Hueco de numeración: si la base falla DESPUÉS de numerar (muy raro) el contrato no queda pero el número DTM se consume. Un intento rechazado por términos desactualizados, falta de base o permisos **no** consume número (comprobado).
* La ruta de migración de los avisos se probó con las migraciones 340–344, 346, 348 y 349 de la consolidación sobre la línea base (345 y 347 necesitan otras y no tienen que ver con avisos); el preflight de su TEST real es quien confirma su caso y le dice qué archivo usar.
* Los contratos AMBIGUOS (p. ej. la reserva interna del caso 9) no los borra la limpieza: se borran a mano si usted lo decide.
* A 390 px el «%» de la fila de comisión efectiva puede quedar en otra línea (solo estético).

### Ronda 11 — categoría P8, fechas de la asistencia y botón «Reservar» de un Programa
* **Matriz de la categoría:** ahora dice «PVP al cliente (con fee, sin asistencia)» y avisa que el precio **no incluye** la asistencia por día (costo 4.000 por persona que paga = 4 días × 1.000). Ejemplo P8: tarifa 1.000.000 → **1.031.000**; con 2 adultos la asistencia se vende en **11.000** y el total es **2.073.000** (la pantalla de reserva muestra «Precio del programa + Asistencia = total»).
* **Listados:** el «desde» público dice «no incluye asistencia por día»; el listado interno de Programas ya no muestra el neto guardado de la modalidad anterior: muestra «desde (PVP al cliente, con fee, sin asistencia por día)».
* **Fechas de la asistencia:** el documento (/contrato y /c) muestra las fechas reales de cobertura (por ejemplo «10 de marzo de 2027 → 13 de marzo de 2027» con 1 noche adicional). Un tour o traslado sin calendario sigue diciendo «Por confirmar». Los contratos anteriores no se modifican.
* **Botón «Reservar» de un Programa:** el personal interno va a la reserva interna; agencia y freelance van a su portal B2B (ya no a una ruta interna que no pueden abrir); un visitante vuelve a la ficha pública.
* **Cómo probarlo en TEST (sin tocar sus datos):** con la cuenta agencia.461 abra un Programa desde el tarifario y pulse «Reservar»: debe llevarle a su portal. Con operaciones.461 debe abrir la reserva interna.
* **Pendiente (no construido):** cotización personalizada de Programas para B2B y para visitantes anónimos (ver informe técnico §9.4).

### Ronda 12 — Cotización personalizada de Programas (agencia/freelance, visitante anónimo y personal interno)
**Migración nueva: 371** (`20260601000371_cotizacion_programa_interes.sql`). Antes de aplicarla corra `preflight_371_cotizacion_programa_interes.sql` (debe decir «LISTA PARA APLICAR 371»); después `postcheck_371_cotizacion_programa_interes.sql` (debe decir «371 CORRECTA»). Rollback probado: `rollback_371_cotizacion_programa_interes.sql` (se niega si ya hay intereses registrados). Va **antes** de publicar el código. Las migraciones 370 y 371 son las únicas nuevas de esta ronda.

**Qué puede hacer cada persona**
* **Visitante sin sesión:** en la ficha pública de un Programa publicado pulsa «Cotizar este programa», elige estructura (categoría, salida o hotel + vigencia con noches adicionales), fechas, habitaciones, niños, infantes y los servicios adicionales configurados, deja su nombre, correo y teléfono y guarda. Recibe el documento de la cotización (mismo formato de siempre: UN ítem «Paquete Turístico…», servicios incluidos sin precio propio, total exacto) con un enlace que puede imprimir o compartir. Puede pulsar **«Me interesa · quiero asesoría»**: se avisa en la campana a los usuarios internos activos que pueden gestionar cotizaciones (superadmin, gerencia, administración, operaciones y venta de la agencia). Pulsar dos veces no duplica el aviso. **Esto no crea reserva, cobro, obligación con proveedores ni cuenta de aliado.**
* **Agencia/freelance activos:** desde su portal (`/portal/b2b/programas/[id]` → «Cotizar este programa para un cliente») arma la cotización, elige **PVP** (su comisión queda pendiente) o **NETO** (su comisión se descuenta) y ve **su propia comisión**, nunca costos del proveedor ni datos de otros aliados. La cotización queda a su nombre en «Mis cotizaciones», con el documento para el cliente (en NETO muestra solo el total exigible; nunca la comisión). Desde allí usa el «Solicitar contrato» de siempre y ve su estado.
* **Personal interno:** en la ficha de la cotización (`/dashboard/cotizaciones/[id]`) pulsa «Convertir en contrato»: se abre la reserva interna **precargada**. El servidor vuelve a calcular el precio; **si cambió desde que se cotizó, aparece el aviso «El precio cambió» y hay que marcar la confirmación expresa** antes de «Generar reserva». El contrato nace por el flujo financiero de siempre (obligaciones, comisión, TRM provisional) y la cotización queda «convertida» con su número.

**Vigencia:** se usa la regla que ya tenían las cotizaciones del carrito: **1 día, recortada a la fecha de salida**; una salida pasada se rechaza. No hay un parámetro configurable; si quiere otra duración para Programas, es una decisión nueva.

**Cómo revisarlo en TEST sin tocar sus datos (cuentas sintéticas ya documentadas, contraseña `Prueba461!`):** (1) cerrada la sesión, abra un Programa publicado y cotice; (2) entre con `agencia.461@t461.test`, cotice en NETO y pulse «Solicitar contrato»; (3) con `operaciones.461@t461.test` abra la cotización y conviértala; cambie el fee del Programa y repita para ver la reconfirmación. Las cuentas se crean con `cuentas_portal_revision_461.sql` (solo si no existen; no reinicia contraseñas).

**Límites que usted debe conocer:** (a) el «Solicitar contrato» del aliado sigue avisando por la lista de correos de `config_solicitudes` (migración 323, sin cambios); (b) en la conversión el personal interno vuelve a capturar los pasajeros; (c) no se probó de punta a punta una cotización de freelance, una anónima con servicios opcionales elegidos ni una de Programa NETO histórico; (d) los costos de hosting no se pueden medir localmente.

### Ronda 13 — conversión de cotizaciones protegida, freelance, servicios opcionales y pasajeros del aliado
**Migraciones: 371 (corregida, aún sin aplicar en ningún sitio) y 372 (nueva).** Orden: `preflight_371` → 371 → `postcheck_371` → `preflight_372` → 372 → `postcheck_372`. Deshacer (solo si hace falta): `rollback_372` y luego `rollback_371`; ambos se niegan a borrar datos ya registrados. Siguiente número libre: **373**.

**Qué cambió para usted**
* **La 371 ya no borra tipos de aviso.** Antes reemplazaba la lista de tipos y habría eliminado `cotizacion_publica` y `compra_por_vencer`; ahora solo AGREGA el tipo nuevo y conserva todos los que ya existen o ya están en uso.
* **Convertir una cotización en contrato es seguro:** el sistema revisa en el servidor (no solo en pantalla) que la cotización exista, sea de su agencia, esté abierta, no esté vencida ni con la salida pasada, sea de ese Programa y sea exactamente la misma oferta que se guardó. Si dos personas intentan convertir la misma cotización a la vez, solo una avanza; la otra ve «otra sesión está convirtiendo esta cotización». Si el contrato se crea pero el vínculo con la cotización falla, el sistema lo avisa y, al reintentar, **no crea un segundo contrato**: vincula el que ya existe.
* **Si el precio de hoy es distinto al cotizado**, la pantalla exige tildar «Confirmo el nuevo precio»; y aunque alguien saltara el botón, el servidor lo vuelve a exigir.
* **El freelance** cotiza igual que la agencia (PVP o NETO, ve su comisión, no ve costos), su cotización queda a su nombre, puede dejar preparado un pasajero adicional y pedir contrato.
* **Los pasajeros que prepara el aliado llegan precargados** a la reserva interna (el personal los revisa).
* **Visitante con servicios opcionales:** puede marcarlos (ej. el tour); el documento nombra el servicio pero nunca muestra su costo ni márgenes.
* **Programa de neto histórico:** se cotiza con la misma regla de siempre (neto ÷ (1 − markup)).
* **Interés del visitante:** además del aviso al personal con permiso, el visitante queda en el CRM como cliente final (origen «Cotización tarifario (B2C)») con una nota que cita la cotización; un segundo clic no duplica nada.
* **«Solicitar contrato» del aliado** ya no depende de la lista de correos: avisa a los usuarios internos activos con permiso de ventas de la agencia (los desactivados no reciben nada).

**Cómo revisarlo en TEST sin tocar sus datos:** entre con `freelance.461@t461.test` (clave `Prueba461!`), cotice el Programa 46120 en PVP, guarde un pasajero adicional en «Mis cotizaciones» y pida contrato; entre como `operaciones.461@t461.test`, abra la cotización y pulse «Convertir en contrato»: verá el pasajero precargado. Cambie el fee del Programa y repita para ver la reconfirmación.

**Límite honesto:** no hay tabla de seguimientos en el CRM; el «vínculo» es el contacto con su nota. Los costos en la nube (Vercel/Supabase) no se pueden medir en local.

### Ronda 13 (seguimiento de auditoría) — migración 373: conversión sin contratos a medias
**Migración nueva: 373** (después de la 372). Orden: `preflight_373` → 373 → `postcheck_373`. Deshacer solo si hace falta: `rollback_373` (se niega si ya hay reclamos). Siguiente número libre: **374**.
* **Qué arregla:** si una persona está convirtiendo una cotización y otra intenta lo mismo, la segunda espera («otra sesión está convirtiendo») aunque el contrato de la primera ya tenga su encabezado; solo se vincula un contrato cuando quien lo creó declaró que quedó COMPLETO. Si el intento termina mal y se revierte, la cotización sigue abierta y el reintento crea UN solo contrato completo.
* **Si aparece «Existe un contrato de un intento anterior que no se confirmó como completo»:** hay un contrato a medias de un intento que se cayó; pida a soporte revisarlo (revertirlo o confirmarlo). El sistema no crea otro ni lo vincula a ciegas.
* **Quien se quedó dormido más de 15 minutos** ya no puede crear su contrato si otra persona tomó el relevo.
* **Evidencia restaurada:** los 77 archivos de evidencia de la ronda 10 que estaban en el repositorio se devolvieron a su estado en `HEAD` (sin cambios de contenido); la evidencia nueva sigue fuera de Git con sumas de verificación.

### Ronda 14 (auditoría R14-1) — solo se cotiza lo que está publicado, también por «llamada directa»
Sin migración nueva. Antes, la página mostraba «no encontrado» para un programa no publicado, pero alguien con conocimientos técnicos podía llamar directamente al servidor y obtener (o guardar) una cotización de ese programa. Ahora el **servidor** aplica la misma regla de la ficha pública (programa PUBLICADO y con DESTINO asignado) antes de calcular y antes de guardar nada, para el visitante, la agencia y el freelance; responde siempre «Este programa no está disponible para cotizar.», sin revelar el motivo. El personal interno sigue pudiendo trabajar borradores. Se probó llamando directamente a las acciones reales con los tres tipos de usuario: antes del arreglo se guardaban cotizaciones de programas no visibles; después no se escribe nada (ni cotización, ni persona, ni contacto del CRM, ni aviso). Los programas publicados y con destino siguen cotizándose normalmente.

### Ronda 15 (auditoría R15-1) — la cotización de un Programa ya no parece un contrato
Sin migración. El documento de una **cotización** de Programa (el enlace que recibe el cliente, también al imprimir o guardar en PDF) mostraba «Total del contrato», «Total pagado», «Saldo pendiente», las cláusulas del contrato y las firmas. Ahora muestra: **Valor cotizado** (para agencias en modalidad NETO, el valor neto a pagar; nunca el PVP), **Válida hasta**, **Estado de la cotización** (Vigente / Vencida / Convertida en el contrato N / Descartada) y el aviso «sujeta a disponibilidad y confirmación. No constituye reserva en firme hasta su confirmación». No aparecen saldo, pagado, cláusulas, constancia ni firmas. **No se escribió ni se cambió ningún texto legal**: el contrato real (el que se genera al convertir) conserva exactamente sus cláusulas, constancia, firmas y valores. En PDF, tras el ajuste de impresión, 2 de las 6 variantes caben en una hoja y 4 ocupan dos (la 2.ª solo con los datos de pago y el pie; ver «Cierre de liberación»).

## Cierre de liberación (puertas G1 y G2) — qué se entrega, qué no, y en qué orden aplicarlo

> Resumen único y autorizado (en inglés): [`pr461-resumen-liberacion.md`](./pr461-resumen-liberacion.md). Esta sección es su versión para usted; **si algo de rondas anteriores la contradice, manda esta sección.**

**Build que se libera:** `5VHbXrZtafmIsqPGSeCC0` (la huella del código fuente no cambió desde ese build; lo único que se tocó después fue el verificador y la documentación). Nada está en `git add`, ni commit, ni push, ni desplegado; ningún SQL se corrió en su base real.

**Orden de migraciones en TEST (una por una, cada una con su consulta de verificación):**
1. **371** → `preflight_371_…` (debe decir «LISTA PARA APLICAR 371») → aplicar `…000371_cotizacion_programa_interes.sql` → `postcheck_371_…` («371 CORRECTA»).
2. **372** → `preflight_372_…` («LISTA PARA APLICAR 372»; exige la 371) → aplicar la 372 → `postcheck_372_…`.
3. **373** → `preflight_373_…` («LISTA PARA APLICAR 373»; exige la 372) → aplicar la 373 → `postcheck_373_…`.
Las tres son **aditivas** (no tocan datos existentes) y cada una trae su `rollback_…`, que se niega a correr si ya hay datos. **Primero las migraciones y recién después el código.** Si un preflight dice «NO APLICAR» porque la tabla de esa migración ya existe, significa que ya está aplicada: confirme con su postcheck y siga; cualquier otro «NO APLICAR», deténgase y avise. El orden de las anteriores (355 o bootstrap, 360 a 370) no cambió (sección 1).

**Qué funciona hoy (puede probarlo en TEST):**
* **Reserva interna** de un Programa con comisión sobre el precio del proveedor, en PVP y NETO, COP y USD, con **servicios adicionales** y con la **asistencia por día** (la asistencia por día **sí se cobra**: es un servicio más, con su propio proveedor; las frases antiguas que dicen que se ignora son historia).
* **Cotización del visitante anónimo** de un Programa **publicado y con destino asignado** (con servicios opcionales si los tiene); el servidor rechaza cotizar uno no publicado aunque alguien llame directamente.
* **Cotización del aliado** (agencia o freelance) desde su portal: elige PVP o NETO, elige servicios opcionales, prepara pasajeros, comparte el enlace y solicita el contrato (**el aliado sí puede elegir servicios**; las frases antiguas que dicen que no, son historia). El contrato lo crea el personal interno desde la cotización: la conversión es única y se recupera sola si se interrumpe a la mitad.
* **Documento de la cotización** (pantalla, impresión y PDF): dice «Valor cotizado», «Válida hasta» y «Estado de la cotización»; ya no muestra total pagado, saldo, cláusulas ni firmas del contrato. El contrato convertido no cambió.

**Límites conocidos (todos):**
* El costo real en la nube (tiempo de ejecución, tráfico de Supabase, CPU) **no se pudo medir** en local; lo medido en local está en el resumen. Medido: cada cambio de selección cuesta **1 acción (anónimo), 2 (aliado) o 2 (reserva interna)**, sin consultas periódicas ni reintentos automáticos; con **dos pestañas abiertas los costos se suman** (no hay ahorro entre pestañas). La única consulta periódica hallada es la campanita de avisos del panel interno (cada 30 s con la pestaña visible), que no es de este cambio.
* **4 de las 6 cotizaciones en PDF ocupan dos hojas** (la segunda lleva solo los datos de pago y el pie); las otras dos caben en una. **Decisión suya pendiente:** acortar textos o aceptar dos hojas.
* Servicios en una moneda distinta a la del Programa se **rechazan** (no hay regla de conversión); la diferencia en cambio realizada sigue en #43. Servicios cuya tarifa depende del alcance del traslado u horarios solo se venden desde el carrito.
* Los avisos de «solicitud de contrato» del aliado ya se alinean con los del visitante: la migración 372 reemplaza el bloque de avisos de la función original de la 323 y notifica a usuarios internos activos de los roles permitidos y de la agencia de la cotización (superadmin sin ese filtro de agencia). Ya no usa los correos de `config_solicitudes`. No hace falta otra migración ni una decisión adicional para ese cambio.
* En el portal del aliado, la **vista previa de comisión de Programas por hotel y vigencia** sigue sin mostrar comisión (ya era así).
* Si la base falla DESPUÉS de numerar un contrato (muy raro) se consume el número DTM sin contrato; un intento rechazado antes de numerar no consume número.


---

## Ronda 16 — lo que cambió después de su rechazo de la Preview (léalo antes de volver a revisar)

> La aprobación técnica anterior queda **retirada**. Esta ronda corrige **juntos** los tres puntos que usted rechazó. Detalle técnico (en inglés): [`pr461-ronda16-rechazo-preview.md`](./pr461-ronda16-rechazo-preview.md). **No hay migración nueva** (siguen 371 → 372 → 373; la siguiente libre es la 374) y el código nuevo no la necesita.

### 1. Documento del cliente: una sola fila «Paquete Turístico» **con** las tarifas de adulto y de niño

* Antes, con cualquier servicio (por ejemplo la asistencia) el documento mostraba «—» en las tarifas por persona. Ahora muestra UNA fila con la tarifa del adulto y del niño **incluyendo** la asistencia, los servicios y las noches adicionales que se pueden atribuir con certeza. Los servicios siguen listados como incluidos, **sin precio propio**, y el total guardado no cambia.
* Sus dos ejemplos: **2 adultos con asistencia (PVP)** → 2 × **$ 1.005.000** = **$ 2.010.000**. **2 adultos + 1 niño en NETO** (comisión del programa 100.000 + participación en la asistencia 1.500) → adulto **$ 964.500**, niño **$ 484.500** = **$ 2.413.500**.
* Cuándo sigue mostrando solo el total exacto (siempre dice por qué): un servicio que cubre a alguien que no paga (un infante) o cuyo importe no se divide en centavos exactos entre quienes pagan; y **en NETO con fee bancario ≠ 0 cuando hay adultos Y niño** (el precio del proveedor por clase no se guarda, así que la comisión por clase no se puede demostrar). Con fee 0, o con solo adultos, sí se detalla. Nunca se inventan promedios ni se recalcula con el catálogo de hoy.
* Las cotizaciones de un aliado en NETO ahora guardan esa evidencia y también muestran las tarifas por persona.

### 2. Tarifa pública completa: la asistencia por día ya está incluida

* Con «Precio de venta del proveedor» y asistencia por día configurada en General, el **listado**, el **«Desde»**, las **tablas de la ficha**, el **PDF público del programa** y las vistas del aliado muestran la tarifa **con** la asistencia (antes decían «no incluye asistencia por día»). Ejemplo: 1.000.000 + 5.000 = **1.005.000** por adulto; con 2 adultos la cotización da **2.010.000**, igual.
* Se calcula una sola vez, por persona, con los días aplicables, el MK y el fee del programa y el redondeo del programa. Si el programa ya tiene una asistencia incluida en el precio base (o una obligatoria) **no se suma otra vez**. En hoteles por vigencia, cada noche adicional suma un día de asistencia: la ficha lo avisa y la cotización lo detalla.
* **Decisión suya pendiente:** para que «tarifa pública × personas = total cobrado» sea exacto con cualquier número de pasajeros, el redondeo de la asistencia ahora se aplica **por persona** (antes, sobre el total). En sus importes limpios no cambia nada; en las pruebas sintéticas con fee, p. ej. P8 pasó de 2.073.000 a 2.074.000. Los contratos ya guardados no se tocan. Si prefiere el criterio anterior, es un cambio de una línea, pero la tarifa pública no cuadraría con el total para algunos tamaños de grupo.

### 3. Aviso de «interés en la cotización» completo

* El aviso dice **«Un visitante mostró interés en la cotización C-xxxx»** (campana y notificación del navegador), y al hacer clic abre **la cotización** (ya no un contrato inexistente / 404). La ficha de la cotización muestra ahora **el interés, la fecha y el mensaje** del visitante.
* Lo reciben los usuarios internos activos con permiso de su agencia (más superadmin), una sola vez por persona aunque el visitante pulse varias veces; no lo reciben la otra agencia ni los aliados. Los avisos de soporte de pago y de solicitud de contrato de un aliado funcionan como antes.

**Cómo verlo en Netlify (TEST):** (a) abra un programa con «Precio de venta del proveedor» y asistencia por día: compare el «Desde» del listado, la ficha y el PDF con la cotización de 2 adultos; (b) genere una reserva de 2 adultos + 1 niño con asistencia y abra su documento; (c) como visitante, cotice y pulse «Me interesa» con un mensaje; entre como operaciones/gerencia, abra la campana y haga clic.

### Ronda 16b — alcance completado tras el segundo rechazo (léalo junto con lo anterior)

* **Decisión suya confirmada:** la asistencia por día se redondea **por persona** y luego se multiplica, para ventas **nuevas**; los contratos ya guardados no se tocan.
* **NETO con fee distinto de 0, adultos y niño:** ahora el documento trae las tarifas de adulto y de niño **para reservas y cotizaciones nuevas**, porque la reserva **congela** la evidencia exacta por clase. Requiere la **migración 374** (aditiva): orden para TEST **…373 → 374 (preflight → aplicar → postcheck) → recién después el código**. Los contratos anteriores a la 374 siguen mostrando el total exacto (no se infiere nada).
* **Asistencia incluida vs. asistencia obligatoria adicional:** si está **incluida en el precio base**, la tarifa pública no suma nada; si hay una **asistencia adicional obligatoria**, la reserva no suma la asistencia por día sino ese servicio, y la tarifa pública suma **su precio de venta por persona** (MK y fee una sola vez); si no hay ninguna, suma la asistencia por día. Cuando el precio de ese servicio no es único para la oferta (por grupo, recargo individual, vigencias distintas, otra moneda…), no se publica un número.
* **Falla cerrado:** si la configuración de servicios no se puede leer o está incompleta, el listado dice «Consultar» y la ficha, el PDF y la cotización muestran «Las tarifas de este programa no están disponibles por el momento» — sin importes adivinados y sin errores técnicos —; al volver la lectura, se recupera sola.
* **Estado de la verificación:** build `LqamVGDH69JW9flYS4hgf`; migración 374 probada (preflight, aplicar, postcheck, reaplicar, rollback) en una base desechable; las ocho modalidades en pila real, una tras otra, con 0 fallos (avisos 72, pública 279, reservas 972, servicios 645, cotizaciones 247, asistencia 117, estructuras 287, recursos 66). Detalle en [`pr461-ronda16-rechazo-preview.md`](./pr461-ronda16-rechazo-preview.md) §9.


### Ronda 18 — servicios obligatorios en la tarifa pública

* La tarifa pública por persona (listado, «Desde», ficha, PDF y vistas del aliado) ahora suma **todo servicio adicional obligatorio** del programa (tour, traslado, otro, además de la asistencia), con el mismo margen y fee que usa la cotización, una sola vez. Lo **opcional** y lo **incluido en el precio base** no se suma.
* Si algún obligatorio **no tiene un importe único por persona** (cobro por grupo, recargo individual, vigencias distintas, otra moneda…), el programa muestra **Consultar** / «tarifas no disponibles», nunca un precio parcial; en ese caso la cotización en línea tampoco se ofrece (la reserva interna sigue calculando el precio exacto del grupo).
* **Decisión suya por confirmar:** el redondeo por persona (ya confirmado para la asistencia) se extiende a todo servicio obligatorio por persona en ventas NUEVAS, para que tarifa pública × personas = cotización. Los contratos guardados no se recalculan.
* Sin migración nueva. Detalle y estado de la verificación en [`pr461-ronda18-servicios-obligatorios.md`](./pr461-ronda18-servicios-obligatorios.md).
