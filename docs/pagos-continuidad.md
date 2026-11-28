# Pagos Stripe: estado de continuidad (28-11-2026, 23:30 UTC; último código `fda984f6`)

Archivo para retomar el trabajo en una sesión nueva sin repetir la investigación. No contiene secretos.

## Reglas vigentes

- Solo entorno TEST.
- No fusionar PR, no tocar `main`, no modificar producción ni su base, no activar cobros reales.
- No alterar BIZ-001…005 ni cortesías. Conservar DEMTST, DEMTS2 y DEMTS3 como evidencia.
- Sin claves en el chat: los accesos se dan por formularios seguros.

## Código

- **Rama:** `claude/pagos-panel`. PR #143 (contiene todo; el PR #142 queda superado: cerrarlo sin fusionar).
- **Último commit:** `e1f33793`. CI en verde y vista previa en `https://claude-pagos-panel.podcastdelmigrante.pages.dev`.
- **Pruebas:** 636 del sitio y 75 del panel, sin red. Se ejecutan con `node --test tests/*.test.mjs` y `cd admin-worker && npm test`.
- **Correcciones principales**, en orden:
  1. API fijada en `2025-01-27.acacia`.
  2. Webhooks atómicos: reserva del evento, UPSERT con versión, confirmación única del primer pago.
  3. Condiciones v2.
  4. Intento `incomplete` ≠ suscripción contratada, con la migración 0007.
  5. Idempotencia de Checkout: firma de los parámetros + `expires_at` por tramos de 10 min.
  6. Devolución y cancelación con claves estables.
  7. Diagnóstico `error_*` con Request-Id.
  8. La conciliación recupera facturas y devoluciones perdidas.
  9. `waitUntil` en Checkout y cierre de las sesiones sobrantes.

## Base de pruebas

- **D1:** `podcastdelmigrante-directorio-test`, id `b5dc23a4-7c79-4e96-99a7-abf97456d92d`. Migraciones 0001–0007 aplicadas; índice `idx_billing_subs_one_contracted`.
- **Cuenta de Cloudflare:** `995d68c07f2eeee21e3cf78b58bf6f89`.

## Empresas ficticias

| Empresa | Estado real en TEST |
|---|---|
| DEMTST (`SOL/MEM/PAY-20261128-DEMTST`) | Pagada con condiciones v1. Factura 24.99, comisión 1.02. Suscripción activa. |
| DEMTS2 (`…-DEMTS2`, correo real de la dirección) | Pagada con condiciones v2. Comisión 1.02. Portal y recibo verificados. |
| DEMTS3 (`…-DEMTS3`, token `yFoGja3upvhu56fzitQmJnisWtH7WX0z`, enlace válido hasta el 5-dic) | Rechazo con la tarjeta 9995 → intento `incomplete_expired`. **Falta el pago con 3-D Secure** (tarjeta 4000 0025 0000 3155). |
| DEMTS4 (`SOL/MEM-20261128-DEMTS4`) | **Falta crearla** con el bloque SQL de dos instrucciones. Es para la fase 4 con Test Clock. |

## Verificación real (22:40 UTC)

`node scripts/pagos-test/verificar.mjs` → **TODO OK**:

- 2 facturas pagadas;
- ingresos 49.98, comisiones 2.04, neto 47.94 CAD;
- diferencia con Stripe 0.00;
- protección intacta y ningún evento atascado.

## Escenario Test Clock DEMTS4 (TEST real)

- **Corrida 1** (reloj `clock_1UguLH…`): pasos 0–4 correctos. Hallazgo: la recuperación de ingresos de Stripe canceló la suscripción unos 2 días después del rechazo, antes de la gracia de 7 días. Además, la gracia contaba desde la hora real. Se corrigió en `fda984f6`: la gracia cuenta desde la finalización de la factura rechazada, y el escenario se puede repetir. La alerta `alerta_cancelacion_inesperada: 1` del verificador viene de esta corrida y es la esperada.
- **Corrida 2** (reloj `clock_1UguNs2YP6njtwDV0SCtJUft`): pasos 0–7 **correctos**:
  - alta pagada;
  - renovación rechazada (`past_due`, en gracia);
  - gracia vencida a los 8 días, sin borrar nada;
  - cambio de tarjeta y cobro;
  - cancelación al final del período, con la membresía conservada.
- **Paso 7b** (devolución): Stripe respondió 403. La clave necesita **Charges and Refunds: Write**.
- **Verificador después de las corridas:**
  - 0 críticos;
  - 5 facturas pagadas;
  - ingresos 124.95, comisiones 5.70, neto 119.25 CAD;
  - diferencia con Stripe 0.00.
- **Comisión:** 1.22 CAD con la tarjeta de prueba de EE. UU. (4242) y 1.02 CAD con la canadiense.

## Accesos temporales de TEST

Guardados en el entorno de la sesión como secretos de red; el proxy los inyecta.

- **Stripe** `automatizacion-test`, en `api.stripe.com`. Permisos verificados:
  - **Write:** Test clocks, Customers, PaymentMethods, Subscriptions, Invoices, Refunds;
  - **Read:** Prices, Balance, Charges, Checkout Sessions.
- **Cloudflare** `d1-lectura-pruebas`: solo **D1 Read**, vence el 5-dic-2026.
- **Red:** `api.stripe.com` añadido a los hosts permitidos del entorno.

Para usar los scripts desde Node:

```
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node scripts/pagos-test/verificar.mjs
NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt node scripts/pagos-test/escenario-renovacion.mjs --ejecutar
```

## Pendiente (en orden)

1. **Dirección:**
   - Stripe → clave `automatizacion-test` → **Charges and Refunds: Write** (solo TEST), para el paso 7b;
   - Stripe TEST → Settings → Billing → Revenue recovery: reintentos de 2 semanas o más antes de cancelar, coherente con los 7 días de gracia;
   - pagar DEMTS3 con 3-D Secure;
   - desplegar el panel de pruebas: aplicación de Access para `admin-pruebas.podcastdelmigrante.com`, Workers Builds en la rama `claude/pagos-panel` con el directorio `admin-worker` y el comando `npx wrangler deploy --env pruebas`, y sus variables y secretos según `docs/facturacion-panel-configuracion.md`;
   - después, pulsar «Conciliar ahora» en el panel.
2. **Claude:**
   - repetir `escenario-renovacion.mjs --ejecutar` cuando exista el permiso (crea un reloj nuevo; los pasos 0–7 ya pasaron);
   - volver a ejecutar `verificar.mjs`;
   - revisar el panel.
3. **Revocar los accesos temporales al terminar:**
   - borrar la clave `automatizacion-test` y el token `d1-lectura-pruebas`;
   - quitar `api.stripe.com` y los secretos de red del entorno.
4. **Producción:** requisitos en `docs/pagos-produccion.md`, sección 1, entre ellos:
   - la tarea obligatoria de la cuenta de Stripe;
   - las obligaciones fiscales y Stripe Tax;
   - el precio real como **Exclusive** (hoy en TEST es `unspecified`);
   - los correos de Stripe y el portal en modo real;
   - las claves y el webhook reales;
   - las migraciones 0006 y 0007 en producción;
   - el PR que habilita el modo real.
