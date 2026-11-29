# Pagos del Perfil Premium: preparación para producción

**Estado: producción NO activada.** Este documento reúne lo pendiente, el orden de despliegue y la recuperación ante errores. Nada aquí se ejecuta sin autorización expresa de la dirección.

## 1. Requisitos para activar producción

| # | Requisito | Responsable | Estado |
|---|---|---|---|
| 1 | Completar la **tarea obligatoria pendiente** de la cuenta de Stripe (verificación del director) | Dirección | Pendiente |
| 2 | **Obligaciones fiscales** (GST/HST/PST) confirmadas con el contador: registro y provincias | Dirección y contador | Pendiente |
| 3 | Precio en **modo real**: 24.99 CAD mensual, con comportamiento fiscal **Exclusive** (impuestos aparte; solo se fija una vez) | Dirección en Stripe | Pendiente |
| 4 | **Stripe Tax**: registros por provincia y activación; después, `STRIPE_AUTOMATIC_TAX=1` y una prueba de extremo a extremo con impuestos en AB, ON, QC y BC | Dirección y Claude | Pendiente |
| 5 | **Identidad pública en Stripe** (Settings → Business → Public details): nombre comercial, descriptor del extracto bancario, correo y teléfono de soporte, dirección | Dirección | Revisar |
| 6 | **Correos de Stripe al cliente** (Settings → Customer emails): recibos y facturas de pagos exitosos, pagos fallidos y reembolsos; probarlos con una dirección propia | Dirección | Pendiente |
| 7 | **Portal del cliente** en modo real, con la misma configuración del de prueba (paso 2 de la guía) | Dirección | Pendiente |
| 8 | **Revenue recovery** en modo real: Smart Retries de 2 semanas y, al agotarse, cancelar la suscripción | Dirección | Pendiente |
| 9 | **Claves restringidas de modo real** con los permisos mínimos (sección 3), guardadas como secretos solo en Production | Dirección | Pendiente |
| 10 | **Webhook de modo real** a `https://podcastdelmigrante.com/pagos/webhook`, con los mismos 12 eventos y la versión `2025-01-27.acacia` | Dirección | Pendiente |
| 11 | **Base de producción**: aplicar `0006_facturacion.sql` y `0007_suscripcion_contratada.sql` en orden, con verificación previa y posterior | Dirección y Claude | Pendiente (requiere autorización) |
| 12 | Código: habilitar el modo real cambiando `LIVE_MODE_ALLOWED` en un PR revisado y autorizado | Claude, con autorización | Pendiente |
| 14 | **Aprobaciones de Stripe:** si la cuenta exige aprobación humana para las devoluciones (`approval_required`), quien aprueba debe hacerlo en el Dashboard; el panel lo indica | Dirección | Revisar en modo real |
| 13 | Fases 3 a 5 verificadas en **TEST real**, no solo simuladas (ver el informe final) | Claude y dirección | Parcial |

## 2. Orden de fusión y despliegue

1. **No fusionar el PR #142 por separado.** El PR #143 contiene todo el núcleo y todas las correcciones posteriores. Recomendación: cerrar #142 sin fusionar, documentándolo, y fusionar solo #143.
2. Fusionar #143 en `main` **con `PAGOS_ABIERTOS` sin definir en Production**: el código queda desplegado pero los pagos permanecen cerrados (`/pagos/*` responde 503).
3. Aplicar las migraciones 0006 y 0007 en la base de producción (requisito 11).
4. Configurar Production en Cloudflare Pages: `PAGOS_DB` (binding a la base de producción), `STRIPE_SECRET_KEY` (clave real del sitio), `STRIPE_WEBHOOK_SECRET` (webhook real), `STRIPE_PRICE_ID` (precio real), `STRIPE_PORTAL_LOGIN_URL` (portal real), `PAGOS_MODO` y `PAGOS_SITE_ORIGIN=https://podcastdelmigrante.com`.
5. Desplegar el PR que habilita el modo real (requisito 12).
6. Abrir los pagos (`PAGOS_ABIERTOS=1`) y hacer **un pago real de 24.99 CAD de la propia empresa**, devolverlo después, y comprobarlo con el verificador.
7. Desplegar el panel de producción con la sección de Facturación conectada (su propio PR).

## 3. Permisos mínimos de las claves restringidas

**Clave del sitio** (Cloudflare Pages):

| Recurso | Permiso | Para qué |
|---|---|---|
| Checkout Sessions | Write | Crear, consultar y cerrar sesiones de Checkout |
| Subscriptions | Read | Leer el estado al procesar los webhooks |
| Invoices | Read | Leer facturas con el cargo y la comisión |
| Charges | Read | Leer el cargo y la comisión |
| Balance | Read | Leer la comisión real (transacción de saldo) |
| PaymentIntents | Read | Identificar el pago de la factura |
| Customers | Read | Reutilizar el cliente existente al reintentar un pago |

**Clave del panel** (Worker): la del sitio, más **Subscriptions: Write** (cancelar o reactivar, y cancelación inmediata al devolver) y **Refunds: Write** (devolución del primer pago).

**Claves solo de TEST para la verificación automática:**

- `automatizacion-test`, una sola clave para el verificador y los escenarios:
  - **Write:** Test clocks, Customers, PaymentMethods, Subscriptions, Invoices, Refunds.
  - **Read:** Prices, Balance, Charges, Checkout Sessions.
  - **Todo lo demás:** None.
- **Cloudflare:** token **D1: Read** (solo lectura). La plataforma impide cualquier escritura en cualquier base, incluida producción. Las filas de las empresas ficticias las crea la dirección con un bloque SQL.

## 4. Seguridad de los webhooks (revisada)

- **Firma:** HMAC-SHA256 verificada con comparación en tiempo constante y tolerancia de 5 minutos.
- **Cuerpo:** máximo de 512 KB.
- **Eventos de modo real:** rechazados mientras `LIVE_MODE_ALLOWED` sea `false`.
- **Idempotencia por evento:** una reserva atómica impide procesar dos veces la misma entrega; si una entrega simultánea llega mientras otra se procesa, recibe 409 y Stripe la reintenta.
- **Estado:** siempre se relee de la API de Stripe, que es la fuente de verdad; una lectura antigua nunca pisa una más reciente.
- **Registros:** los errores quedan en `billing_audit` sin correos, claves ni secretos, con el `Request-Id` de Stripe para localizarlos.

## 5. Recuperación ante errores

| Situación | Acción inmediata |
|---|---|
| Cualquier anomalía en los cobros | Borrar `PAGOS_ABIERTOS` en el entorno afectado y volver a desplegar. Los pagos se cierran; los webhooks y la conciliación siguen registrando lo ya cobrado. |
| Pago sin registro interno | La conciliación diaria lo recupera. El verificador lo reporta como CRÍTICO. |
| Cobro duplicado | Alerta crítica en el panel. Revisión humana y, si corresponde, devolución desde el panel. Nunca hay devoluciones automáticas. |
| Error al abrir el pago | El cliente recibe una referencia `ERR-…`. En `billing_audit`, la fila `error_checkout` con esa referencia tiene el `Request-Id` para buscarlo en Stripe → Developers → Logs. |
| Revertir el código | Revertir el PR. Las tablas de facturación se conservan; ningún perfil ni estadística depende de ellas. |
| Revertir la migración 0007 | Solo si ninguna membresía tiene a la vez un intento `incomplete` y una suscripción contratada (ver el final de la 0007). |

## 6. Verificación automática

- `node scripts/pagos-test/verificar.mjs`: solo lectura. Compara D1 con Stripe y revisa:
  - aislamiento y estructura;
  - protección de los perfiles;
  - suscripciones y facturas;
  - comisiones y conciliación;
  - sesiones de Checkout;
  - eventos atascados, errores y alertas;
  - separación editorial.

  Sale con código 1 si encuentra algún hallazgo CRÍTICO.
- `node scripts/pagos-test/escenario-renovacion.mjs --plan | --ejecutar`: la fase 4 automatizada con un Test Clock, solo en TEST.
