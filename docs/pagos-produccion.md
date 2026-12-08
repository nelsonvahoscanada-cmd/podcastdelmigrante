# Pagos del Perfil Premium: preparación para producción

**Estado: producción NO activada.** Actualizado el 05-12-2026 (fase final: mes 13 gratuito, disputas, configuración de Stripe LIVE hecha por Diana; ver `docs/pagos-fase-final-2026-12.md`). Este documento reúne lo pendiente, el orden de despliegue y la recuperación ante errores. Nada aquí se ejecuta sin autorización expresa de la dirección.

## 1. Requisitos para activar producción

| # | Requisito | Responsable | Estado |
|---|---|---|---|
| 1 | Completar la **tarea obligatoria pendiente** de la cuenta de Stripe (verificación del director) | Dirección | Hecho (Diana, 12-2026: empresa verificada, transferencias a RBC en CAD) |
| 2 | **Obligaciones fiscales** (GST/HST/PST) confirmadas con el contador: registro y provincias | Dirección y contador | Decisión vigente: **no se recauda GST/HST por ahora**. La arquitectura queda lista para activarlo (`STRIPE_AUTOMATIC_TAX=1`) |
| 3 | Precio en **modo real**: 24.99 CAD mensual (`price_1UhgY82YP6njtwDVQ6ll5XY0`, `premium_mensual_cad`) | Dirección en Stripe | Creado. **Falta comprobar** su comportamiento fiscal (Inclusive / Exclusive / sin definir): ver `docs/pagos-fase-final-2026-12.md` §8.6. No crear un precio duplicado |
| 4 | **Stripe Tax**: registros por provincia y activación; después, `STRIPE_AUTOMATIC_TAX=1` y una prueba de extremo a extremo con impuestos en AB, ON, QC y BC | Dirección y Claude | Pendiente |
| 5 | **Identidad pública en Stripe** (Settings → Business → Public details): nombre comercial, descriptor del extracto bancario, correo y teléfono de soporte, dirección | Dirección | Revisar |
| 6 | **Correos de Stripe al cliente** (Settings → Customer emails): recibos y facturas de pagos exitosos, pagos fallidos y reembolsos; probarlos con una dirección propia | Dirección | Pendiente |
| 7 | **Portal del cliente** en modo real, con la misma configuración del de prueba (paso 2 de la guía) | Dirección | Hecho (Diana): método de pago, facturas, cancelar al final del período, avisos |
| 8 | **Revenue recovery** en modo real: 8 reintentos en 2 semanas y, al agotarse, cancelar la suscripción (verificado en TEST: a los 8 días sigue `past_due`; a los 16, cancelada) | Dirección | Hecho (Diana) |
| 9 | **Claves restringidas de modo real** con los permisos mínimos (sección 3), guardadas como secretos solo en Production | Dirección | Pendiente |
| 10 | **Webhook de modo real** a `https://podcastdelmigrante.com/pagos/webhook`, con los **15 eventos** de `EVENTOS` en `functions/_lib/pagos.js` (lista exacta en `docs/pagos-fase-final-2026-12.md` §8.7) y la versión `2025-01-27.acacia` | Dirección | Pendiente |
| 11 | **Base de producción**: aplicar `0006_facturacion.sql`, `0007_suscripcion_contratada.sql` y `0008_fidelidad_mes13.sql` en orden, con verificación previa y posterior | Dirección y Claude | Pendiente (requiere autorización) |
| 12 | Código: habilitar el modo real cambiando `LIVE_MODE_ALLOWED` en un PR revisado y autorizado | Claude, con autorización | Pendiente |
| 14 | **Devoluciones con autorización humana** (política comercial aprobada el 01-12-2026): en modo real, Stripe exige la aprobación de una persona antes de ejecutar cualquier devolución. Además, el panel solo permite devolver a `BILLING_ADMIN_EMAILS`, con motivo escrito y el identificador `MEM-…`. Si Stripe la retiene, el panel lo indica | Dirección en Stripe | Pendiente de configurar en modo real |
| 15 | **Crons del Worker de producción** (hoy solo en `env.pruebas`): conciliación diaria `17 9 * * *` y revisión del mes 13 cada hora `47 * * * *`; ponen y retiran el cupón con la clave del panel. Preparados y comentados en `wrangler.toml` (`docs/pagos-cron-produccion.md`) | Claude, con autorización | Código listo; sin desplegar |
| 16 | **Condiciones comerciales y textos legales** del Premium aprobados y publicados (borradores en el repositorio privado `podcastdelmigrante-interno`) | Dirección y asesoría | Pendiente |
| 13 | Fases 3 a 6 verificadas en **TEST real** (29-11-2026): pago con 3-D Secure, renovación, rechazo, gracia, recuperación, cancelación, reintentos agotados, devolución, conciliación y panel | Claude y dirección | Hecho |

## 2. Orden de fusión y despliegue

1. **No fusionar el PR #142 por separado.** El PR #143 contiene todo el núcleo y todas las correcciones posteriores. Recomendación: cerrar #142 sin fusionar, documentándolo, y fusionar solo #143.
2. Fusionar #143 en `main` **con `PAGOS_ABIERTOS` sin definir en Production**: el código queda desplegado pero los pagos permanecen cerrados (`/pagos/*` responde 503).
3. Aplicar las migraciones 0006, 0007 y 0008 en la base de producción (requisito 11).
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
| Disputes | Read | Leer el estado real de una disputa (mes 13: una mensualidad en disputa no cuenta) |

La clave del sitio **no** escribe suscripciones ni cupones: el mes 13 lo pone el panel (`FIDELIDAD_STRIPE_DESDE_WEBHOOK` sin definir).

**Clave del panel** (Worker): Subscriptions **Write**, Charges and Refunds **Write**, Coupons **Write** (o Read si el cupón `pdm-fidelidad-mes-13` se crea a mano), y Read en Invoices, PaymentIntents, Balance y Disputes. Checkout Sessions y Customers: None. Detalle y justificación: `docs/pagos-fase-final-2026-12.md` §8.5.

Ninguna de las dos claves necesita Customer portal, Products ni Prices: el portal usa el enlace sin código del Dashboard y el código no crea sesiones del portal ni lee el catálogo.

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

## 7. Procedimiento consolidado de activación (cuando la dirección lo autorice)

Cada paso termina con su comprobación. Si una comprobación falla, se detiene y se vuelve a la sección 5.

**A. Cuenta y fiscalidad (Dirección, sin código)**

1. **Tarea obligatoria vencida de Stripe:** Dashboard → aviso superior / Settings → Business → *Account details*. Completar la verificación del director. Comprobar que Stripe no muestra avisos pendientes y que los pagos y transferencias están activos.
2. **Información corporativa:** Settings → Business → *Public details*:
   - nombre comercial «El Podcast del Migrante» (eRadio Global Corp.);
   - descriptor del extracto, por ejemplo `PODCASTMIGRANTE`;
   - correo y teléfono de soporte, dirección y sitio web.
   - En Settings → Payouts, la cuenta bancaria canadiense en CAD.
3. **Impuestos (con el contador):**
   - decidir el registro de GST/HST y, si corresponde, de QST y PST;
   - en Stripe Tax, registrar cada provincia donde exista obligación;
   - el precio real con comportamiento fiscal **Exclusive**.
   - Sin esta decisión, producción no se activa.

**B. Configuración de Stripe en modo real (Dirección)**

4. **Producto y precio:** 24.99 CAD mensual, impuestos aparte (*Exclusive*), clave de búsqueda `premium_mensual_cad`.
5. **Portal del cliente y correos al cliente**, igual que en TEST: recibos, pagos fallidos y reembolsos.
6. **Revenue recovery:** 8 reintentos en 2 semanas y, al agotarse, cancelar la suscripción.
7. **Aprobaciones (política aprobada):** las devoluciones reales requieren autorización humana. Activar en Stripe la aprobación de devoluciones para la clave del panel. El panel indica cuándo Stripe retiene una devolución y nunca devuelve dos veces el mismo pago.
8. **Claves restringidas `rk_live_…`**, con los permisos de la sección 3:
   - una clave para el sitio;
   - otra para el panel.
   - Se guardan solo como secretos de Production y nunca se pegan en el chat.
9. **Webhook real:**
   - destino `https://podcastdelmigrante.com/pagos/webhook`;
   - versión `2025-01-27.acacia`;
   - 15 eventos y payload *Snapshot*;
   - su secreto `whsec_…` se guarda como secreto de Production.

**Regla de datos (decisión de la Dirección, 29-11-2026):** la facturación de producción empieza **desde cero**.
- No se traslada nada de TEST: ni empresas DEMO (DEMTST, DEMTS2, DEMTS3, DEMTS4), ni facturas, suscripciones, devoluciones o movimientos.
- Las migraciones 0006 y 0007 solo crean tablas vacías, los parámetros y los cinco perfiles protegidos (BIZ-001 a BIZ-005).
- Las empresas reales, sus miniwebs y sus beneficios comerciales se conservan sin cambios.
- La base de TEST se conserva aparte como evidencia.

**C. Código y datos (Claude prepara; la Dirección autoriza cada paso)**

10. Cerrar el PR #142 sin fusionar. Fusionar el PR #143 con `PAGOS_ABIERTOS` sin definir: los pagos siguen cerrados (503).
11. Base de producción, según `docs/pagos-migracion-produccion.md` (comprobaciones antes y después, y vuelta atrás):
    - copia de seguridad (Time Travel de D1);
    - aplicar `0006_facturacion.sql`, después `0007_suscripcion_contratada.sql` y después `0008_fidelidad_mes13.sql`;
    - comprobar tablas, índices y triggers;
    - comprobar que BIZ-001 a BIZ-005 y las cortesías no cambiaron.
12. Variables de Production en Pages:
    - `PAGOS_DB` → base de producción;
    - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y `STRIPE_PRICE_ID`;
    - `STRIPE_PORTAL_LOGIN_URL`;
    - `PAGOS_MODO=live` y `PAGOS_SITE_ORIGIN=https://podcastdelmigrante.com`;
    - `STRIPE_AUTOMATIC_TAX=1` si se usa Stripe Tax.
13. PR que habilita el modo real (`LIVE_MODE_ALLOWED`), revisado y autorizado.
14. Panel de producción: un PR propio que conecte la Facturación (`PAGOS_DB` y la clave del panel) en `admin.podcastdelmigrante.com`, con la misma comprobación de Access.

**C bis. Parámetros y seguridad administrativa (antes de abrir)**

- Parámetros del panel (cada cambio queda auditado):
  - plazo de entrega: 10 días hábiles;
  - gracia: 7 días;
  - vigencia del enlace: 7 días;
  - devolución: dentro de 30 días.
  - La gracia debe ser siempre menor que el plazo de los reintentos de Stripe (2 semanas).
- Panel de producción:
  - aplicación de Access propia en `admin.podcastdelmigrante.com`, con política *Allow* solo para los correos de la dirección;
  - `BILLING_ADMIN_EMAILS` limitado a quien puede devolver o cancelar;
  - sin `workers.dev` ni direcciones de vista previa;
  - el Worker valida la identidad de Access en cada petición y responde 403 si no la recibe.
- Crons en el Worker de producción: conciliación diaria (09:17 UTC) y revisión del mes 13 cada hora (`47 * * * *`). Comprobar a la hora siguiente que el panel muestra «Revisión horaria del mes 13 al día» y, al día siguiente, la fila `conciliacion` de la auditoría.

**D. Apertura controlada**

15. `PAGOS_ABIERTOS=1` en Production y nuevo despliegue.
16. Un pago real de 24.99 CAD más impuestos de la propia empresa:
    - comprobar el recibo, el webhook, la comisión real y el panel;
    - devolverlo desde el panel;
    - ejecutar la conciliación y el verificador adaptado a producción (solo lectura).
17. Abrir la venta a clientes.

**E. Al terminar TEST**

Revocar los accesos temporales:
- borrar la clave `automatizacion-test` (Stripe → Developers → API keys);
- borrar el token `d1-lectura-pruebas` (Cloudflare → My Profile → API Tokens);
- Claude quita `api.stripe.com` y los secretos de red de la sesión.

La clave `panel-facturacion-test` puede seguir viva mientras exista el panel de pruebas.

## 8. Reversión ante incidentes (producción)

| Incidente | Acción inmediata (minutos) | Después |
|---|---|---|
| Cobro anómalo o duplicado | Quitar `PAGOS_ABIERTOS` en Production y volver a desplegar: `/pagos/*` responde 503 y no se crean más cobros | Revisar en el panel (alerta crítica), devolver desde el panel y conciliar |
| Webhook fallando | En Stripe, Webhooks → *Disable* el destino; Stripe guarda los eventos 3 días | Corregir, reactivar y reenviar los eventos; la conciliación recupera lo perdido |
| Clave comprometida | Stripe → API keys → *Roll key*; actualizar el secreto en Cloudflare | Revisar los registros de Stripe por `Request-Id` |
| Error de código | Revertir el PR en GitHub (nuevo PR de reversión); Pages vuelve a desplegar | Las tablas `billing_*` se conservan; ningún perfil depende de ellas |
| Migración | 0006, 0007 y 0008 solo añaden tablas, índices y triggers. Reversión de la 0007 según su comentario; Time Travel de D1 para volver a un punto anterior | Nunca borrar registros financieros |
| Panel inaccesible | Revisar Access y `ADMIN_EMAILS`; el sitio y los cobros no dependen del panel | — |
