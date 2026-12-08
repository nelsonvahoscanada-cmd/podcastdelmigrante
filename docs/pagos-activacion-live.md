# PR de activación del modo real (LIVE)

**Fecha:** 08-12-2026. **Rama:** `claude/pagos-activacion-live` (sobre `claude/pagos-panel`, PR #143). **Estado:** borrador. Fusionarlo **no cobra nada**: el modo de cada entorno lo deciden sus variables, y las ventas siguen cerradas mientras `PAGOS_ABIERTOS` no lo permita.

## 1. Qué cambia

| Archivo | Cambio |
|---|---|
| `functions/_lib/stripe.js` | `LIVE_MODE_ALLOWED = true`. Nuevo `motivoModo()`: la clave debe ser del **mismo modo** que `PAGOS_MODO`. Clave real sin `PAGOS_MODO="live"` → rechazada antes de salir (`modo_cruzado`); clave de prueba con `PAGOS_MODO="live"` → rechazada |
| `functions/_lib/pagos-env.js` | `PAGOS_MODO` admite `"test"` o `"live"`. Estado separado: **`ready`** (configuración completa) frente a **ventas** (`PAGOS_ABIERTOS`). Modo **piloto** |
| `functions/pagos/webhook.js` | Solo exige `ready`: **cerrar las ventas no detiene** renovaciones, pagos fallidos, devoluciones, disputas ni cancelaciones. Acepta solo eventos del modo configurado |
| `functions/pagos/estado.js` | Solo exige `ready`: quien ya pagó ve su confirmación aunque se cierren las ventas |
| `functions/pagos/enlace.js` y `checkout.js` | Dependen de las ventas (`"1"` o piloto con la solicitud en la lista). `modoPrueba` según `PAGOS_MODO` |
| `functions/_lib/pagos.js` | Sesiones, suscripciones, clientes y devoluciones guardan el `livemode` real y rechazan objetos del otro modo |
| `admin-worker/src/facturacion.js`, `index.js`, `public/` | El panel admite `PAGOS_MODO="live"` con clave real; marca los enlaces como reales; muestra la franja **«MODO REAL»** en rojo |
| `scripts/pagos-test/*` | Sin cambios: siguen solo en TEST (sin `PAGOS_MODO="live"` una clave real se rechaza) |

## 2. Interruptor de ventas `PAGOS_ABIERTOS` (Pages)

| Valor | Contratar (`/pagos/enlace`, `/pagos/checkout`) | Webhook y confirmación |
|---|---|---|
| sin definir / `0` | Cerrado (503) | **Funcionan** |
| `piloto` + `PAGOS_PILOTO=SOL-…` | Solo los enlaces de esas solicitudes | Funcionan |
| `1` | Cualquier enlace vigente generado en el panel | Funcionan |

Aun con `1`, **solo paga quien recibe un enlace individual** generado por el administrador en el panel: no existe un botón público de compra. Las páginas públicas siguen diciendo «solicitud» hasta el PR comercial.

## 3. Primer cobro real controlado (sin abrir las ventas)

1. En el panel de producción: generar el enlace **solo** para la solicitud interna de eRadio Global Corp. (`SOL-…`).
2. Pages Production: `PAGOS_ABIERTOS = piloto` y `PAGOS_PILOTO = SOL-…` (esa solicitud). Nuevo despliegue.
3. Comprobar que cualquier otro enlace responde «no disponible» (503).
4. Pagar CAD $24.99 con la tarjeta de la empresa; comprobar factura, recibo, panel y conciliación; devolver desde el panel.
5. Volver a cerrar: borrar `PAGOS_ABIERTOS` (o `0`). El webhook sigue procesando la devolución y cualquier evento de esa suscripción.

## 4. Configuración por entorno

| Entorno | `PAGOS_MODO` | Clave | `PAGOS_ABIERTOS` |
|---|---|---|---|
| Pages Production | `live` | LIVE restringida (ya guardada) | sin definir → `piloto` → `1` |
| Pages Preview | `test` | TEST | `1` (pruebas) |
| Panel `podcastdelmigrante-admin` | `live` (PR del panel) | LIVE restringida (ya guardada) | — |
| Panel `-pruebas` | `test` | TEST | — |

## 5. Pruebas

- Sitio 674/674 y panel 79/79. Generadores de páginas: `--check` correcto.
- Pruebas nuevas: ventas cerradas con renovación y confirmación procesadas; modo piloto; modo real completo (enlace, checkout, eventos reales aceptados, de prueba rechazados, `livemode=1` guardado); modo cruzado rechazado sin llamar a Stripe; panel en modo real.
