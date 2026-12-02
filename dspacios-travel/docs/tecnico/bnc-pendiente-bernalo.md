# BNC (impuesto no comisionable) — regla pendiente para hoteles Bernalo

> Nota aparte, como pidió el dueño al corregir la BNC en modo tiquete (`lib/reservar/computo.ts`,
> `lib/reservar/bncB2BIndividual.ts`). Esto es un hueco IDENTIFICADO, no construido — queda para
> una tarea futura, documentado para no perderlo.

## El hueco

Un hotel con `modelo_tarifario = 'unidad'` (Bernalo, tarifa por habitación física en
`hotel_tarifas_unidad`) se cotiza con un motor COMPLETAMENTE SEPARADO del resto:
`lib/reservar/computoReservaBernalo.ts` (`computarReservaBernalo`), alcanzable solo desde la
"cotización asistida B2B" de carrito (#102, `lib/cotizacion/asistidaB2B.ts` +
`app/(dashboard)/dashboard/reservar/actions.ts`). El motor normal (`computarReserva`, el que
este fix corrigió) **rechaza** de entrada un hotel Bernalo — ver el guard explícito en
`computo.ts`: *"Este hotel administra su tarifa con el editor Bernalo por unidad... la reserva en
vivo para este modelo todavía no está integrada en Reservar"*.

Al convertir una cotización de carrito, cada línea B2B lleva un `impuesto` que
`compararLineasConCongeladas` congela/compara (igual que ahora lo hace
`bncB2BIndividual.ts` para la cotización individual). Hoy, toda línea Bernalo se arma así
(`reservar/actions.ts`):

```ts
...validadosBernalo.map((v) => ({ clave: v.item.ref ?? "", pvp: v.resultado.precioVenta, impuesto: 0 })),
```

`impuesto: 0` es **correcto** cuando el ítem Bernalo es solo hotel (sin vuelo): un hotel nunca
genera BNC, la BNC es una propiedad del TIQUETE aéreo. Pero `computarReservaBernalo` sí admite un
vuelo real ligado al mismo `armado_paquetes` — `SalidaResueltaBernalo` con
`tipo: "bloqueo" | "empaquetado" | "sin_vuelo"` — y calcula su propio aporte al PVP
(`costoVueloTotal = costoTiqueteSilla × paxConSilla`, `aportePvpVuelo`), con markup o TA según
`aplica_mk`/`ta`, exactamente como el motor normal. Su lectura de `armado_paquetes`
(`computoReservaBernalo.ts`, función `computarReservaBernalo`) selecciona
`"id, activo, pct_mk, moneda, fecha_viaje_inicio, fecha_viaje_fin, destinos(nombre)"` —
**nunca `impuesto_tipo`/`impuesto_fijo`**. El motor Bernalo no tiene, hoy, ningún concepto de BNC.

**Consecuencia concreta:** una reserva Bernalo con un vuelo bloqueo/empaquetado cuyo paquete esté
configurado en `impuesto_tipo = 'tiquete'` (BNC = `tarifa_para_empaquetar` del vuelo) pierde esa
BNC por completo en el carrito B2B — la línea se congela y se compara siempre con `impuesto: 0`,
nunca con el valor real del vuelo. Esto infla la base comisionable del aliado (modo PVP) o el
precio NETO que se le cobra (modo neta) más de lo que debería, en silencio.

## Lo que SÍ queda cubierto (para no confundir el alcance)

- **Vuelo "manual" en el mismo carrito** (`grupo.manuales`, `clase: "vuelo"`, cuando el asesor lo
  teclea a mano en vez de vincularlo a un bloqueo/empaquetado real): SÍ lleva su propia BNC
  (`servicioManual.ts::impuestoNoComisionable`, capturada a mano por quien cotiza) y SÍ se congela/
  compara vía `lineaB2BManual` dentro de `compararLineasConCongeladas`. No es el caso de este hueco.
- **Ítem persona (no Bernalo) del mismo carrito, con vuelo real** (`it.bloqueoId` →
  `computarReserva`): ya corregido por este mismo fix — `v.comp.impuestoTotal` sale del motor
  normal, que ahora SÍ lee `tarifa_para_empaquetar` en modo tiquete.
- **Cotización individual del tarifario (bloqueo/empaquetado/porción/dinámico), B2B, fuera de
  #63:** ya protegida por `lib/reservar/bncB2BIndividual.ts` (`aplicaCandadoBncB2B` +
  `compararBncB2BIndividual`), guardada al cotizar y comparada al convertir.
- **Oferta #63 (salida en modo COP con TRM):** su propio candado por huella de precio/vuelo/TRM
  ya cubre el precio completo, BNC incluida (`impuestoPorPersona63`); no tiene este hueco.

## Qué haría falta para cerrarlo (sin implementar todavía)

1. `computarReservaBernalo` tendría que leer también `impuesto_tipo`/`impuesto_fijo` del
   `armado_paquetes` y, cuando la salida sea `"bloqueo"` o `"empaquetado"` con
   `impuesto_tipo = 'tiquete'`, resolver la `tarifa_para_empaquetar` de esa fuente (mismo criterio
   que `resolverDatosVuelo`/`lib/reservar/computo.ts`) para devolver un `impuestoTotal` propio —
   hoy esa estructura de retorno (`ComputoReservaBernaloOk`) no tiene ningún campo de impuesto.
2. El caller en `reservar/actions.ts` (`validadosBernalo.map(...)`) pasaría a usar ese valor en
   vez del `0` fijo.
3. Probar igual que este fix: tiquete vs. fijo, con y sin vuelo, y que una BNC Bernalo distinta
   bloquee la conversión del carrito igual que ya bloquea un ítem persona.

No se implementa aquí porque toca un motor y una superficie (`ComputoReservaBernaloOk`,
`computarReservaBernalo`, el caller del carrito) fuera del alcance pedido para este fix — que fue
específicamente la BNC de `computarReserva` (tarifario clásico) y de la cotización individual B2B.
