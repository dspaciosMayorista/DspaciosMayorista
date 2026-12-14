# Guía de revisión del dueño · PR #461 · Comisión B2B de Programas (Netlify + base TEST)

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

Qué esperar en TEST: como ya tiene `cotizacion_publica` y `compra_por_vencer`, el preflight 355 mostrará en la fila 7 esos dos tipos y el veredicto pedirá el **bootstrap** (paso 1b).
Con el bootstrap el paso 4 dirá `NO NECESARIA`. El paso 4 solo hace falta si la 355 original ya se aplicó antes en esa base, o si más tarde se aplica de nuevo 340/343 (repítalo entonces).
El bootstrap se niega solo (sin cambiar nada) si la 355 ya está aplicada. Las migraciones 340–352 no se tocan ni se repiten. El código de Netlify va **al final**, después de la sección 2.
**Paso 5 (migración 363, ronda 5):** corrige que, si la reserva falla DESPUÉS de crear el contrato (p. ej. un dato de pasajero), el deshacer automático también fallaba y dejaba el contrato «a medias». Es independiente de 355/360/361/362; aplíquela **antes** de desplegar el código. Con la 363 una reserva que falla no deja contrato, comisión ni obligación; sin ella, la pantalla ahora bloquea el reenvío (para no duplicar) y le indica el número del contrato a revisar en Contratos.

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
* El inicio de sesión con `Prueba461!` se comprobó con el GoTrue real **local**; en el Auth hospedado de Supabase no (use la alternativa del punto 3).
* Hueco de numeración: si la base falla DESPUÉS de numerar (muy raro) el contrato no queda pero el número DTM se consume. Un intento rechazado por términos desactualizados, falta de base o permisos **no** consume número (comprobado).
* La ruta de migración de los avisos se probó con las migraciones 340–344, 346, 348 y 349 de la consolidación sobre la línea base (345 y 347 necesitan otras y no tienen que ver con avisos); el preflight de su TEST real es quien confirma su caso y le dice qué archivo usar.
* Los contratos AMBIGUOS (p. ej. la reserva interna del caso 9) no los borra la limpieza: se borran a mano si usted lo decide.
* A 390 px el «%» de la fila de comisión efectiva puede quedar en otra línea (solo estético).
