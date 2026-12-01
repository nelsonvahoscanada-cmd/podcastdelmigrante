# Pagos Stripe: estado de continuidad (01-12-2026, 01:30 UTC) — TEST CERRADO; preparación de producción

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

## Sesión del 29-11-2026

- **ERR-MX24K1DO-MV (DEMTS3)**:
  - **Causa:** D1 real rechaza los patrones LIKE de más de 50 bytes («LIKE or GLOB pattern too complex»), y el registro de auditoría del Checkout usaba LIKE con el id de sesión, de 66 caracteres. El guardado falló y la sesión se cerró en Stripe (`cs_test_a0wb…`: `expired`, `unpaid`), como estaba previsto.
  - **Corrección `db837405`:**
    - la auditoría compara el final exacto del texto en lugar de usar LIKE;
    - el simulador de D1 impone el mismo límite y el de Stripe usa ids de longitud real;
    - la búsqueda del panel recorta el texto a 48 bytes.
  - **Estado de DEMTS3:** el enlace sigue en `pendiente`; el siguiente intento crea una sesión nueva.
  - **Sin verificar:** la vista previa no es accesible desde la sesión (el proxy de red responde 403), así que la apertura del pago no se comprobó en TEST real.
- **Devolución:** Stripe TEST respondió `403 approval_required`: la devolución quedó retenida hasta que una persona la apruebe en el Dashboard (`apreq_test_61Vqa7QlKUsTK1Fgc16TV4WcI7A89tBuyyUSC1A4uPJg`, factura `in_1UguNt2YP6njtwDVvw3uzFkL`, 24.99 CAD). Al aprobarla, se ejecuta sola. En `d6b86e5f` el panel muestra un aviso claro en ese caso, sin registrar la devolución ni cancelar la suscripción.
- **Reintentos agotados** (reloj `clock_1UhCBi2YP6njtwDVagXV0VT6`, `escenario-renovacion.mjs --ejecutar --agotar`):
  - a los 8 días, la suscripción sigue en `past_due`;
  - a los 16 días, Stripe la cancela (`payment_failed`) y D1 lo refleja;
  - la membresía se conserva.
- **Verificador:**
  - 0 críticos;
  - 6 facturas pagadas;
  - ingresos 149.94, comisiones 6.92, neto 143.02 CAD;
  - diferencia con Stripe 0.00.
  - Avisos esperados: `error_checkout` (el de DEMTS3 antes de la corrección) y `alerta_cancelacion_inesperada` (cancelaciones de las pruebas de impago).

## Cierre de TEST (29-11-2026, tarde)

- **DEMTS3, 3-D Secure (TEST real):**
  - suscripción `sub_1UhCJ42YP6njtwDVmNJRylxf` activa en Stripe y en D1;
  - factura `in_1UhCJ42YP6njtwDVpyIylXwk` pagada: 24.99 CAD, comisión 1.22;
  - una sola `primer_pago_confirmado`;
  - enlace `usado` y membresía `en_revision`;
  - la factura del intento anterior está `void` en Stripe.
- **Devolución de DEMTS4 (TEST real):**
  - `re_3UguNt2YP6njtwDV0aXA6JR4` `succeeded`, única;
  - factura con 2499 devueltos.
  - **Defecto encontrado:** sin fila en `billing_refunds`, porque `charge.refunded` en acacia no trae la lista de devoluciones.
  - **Corregido** en `0fe70124` (el webhook lee el cargo con las devoluciones expandidas) y `349444ec` (la conciliación completa el detalle que falte).
  - **Pendiente:** se completará con «Conciliar ahora» en el panel de pruebas; el verificador lo marca como aviso hasta entonces.
- **Conciliación (verificador):**
  - 0 críticos;
  - 7 facturas pagadas;
  - ingresos 174.93, comisiones 8.14, devuelto 24.99, neto 166.79 CAD;
  - diferencia con Stripe 0.00.
- **Panel:** no desplegado. La sesión no tiene permisos de despliegue y el proxy de la sesión bloquea `*.pages.dev` y `admin-pruebas`. Instrucciones en el informe del 29-11 (Workers Builds desde el Dashboard).

## Cierre definitivo de TEST (29-11-2026, 20:00 UTC)

- **Panel de pruebas** `podcastdelmigrante-admin-pruebas`:
  - desplegado con Workers Builds en la rama `claude/pagos-panel`;
  - protegido con Access y con la verificación de identidad del Worker, sin `workers.dev` ni direcciones de vista previa;
  - solo con la base D1 de pruebas.
- **Conciliación manual del panel (19:30 UTC):** recuperó la devolución `re_3UguNt2YP6njtwDV0aXA6JR4`, que ahora tiene una sola fila (`succeeded`).
- **Cifras:**
  - del 1 al 29 de noviembre en el panel: ingresos 149.94, comisiones 6.92, neto antes de devoluciones 143.02, devoluciones 24.99, neto después 118.03 CAD, MRR 74.97 (DEMTST, DEMTS2 y DEMTS3);
  - verificador sin filtro de fechas: 7 facturas y 174.93 CAD. La séptima es la renovación del reloj de pruebas, con fecha del 28 de diciembre de 2026;
  - diferencia con Stripe 0.00.
- **Alertas de cancelación:** las 2 son de DEMTS4 (impago a propósito con reloj de pruebas, motivo `payment_failed`): `sub_1UguLI…` y `sub_1UhCBj…`.
- **Corrección `54c605ff`:**
  - `invoice.voided` e `invoice.marked_uncollectible` en el webhook;
  - la conciliación cierra las facturas abiertas que Stripe ya cerró (`in_1Ugrpx…` de DEMTS3: `open` → `void` en la próxima conciliación);
  - netos por factura antes y después de devoluciones en el panel y el CSV.
- **Pruebas:** 638 del sitio y 77 del panel, todas correctas.

## Verificación final (29-11-2026, 19:55 UTC)

- **Sin duplicados:**
  - 0 facturas pagadas con el mismo pago;
  - 0 devoluciones repetidas;
  - 0 facturas pagadas sin comisión, cargo o membresía;
  - una sola confirmación de primer pago por membresía (DEMTST, DEMTS2, DEMTS3 y DEMTS4).
- **Pagos rechazados del panel (8):**
  - 2 de DEMTS3: intentos del 28 de noviembre antes de 3-D Secure;
  - 6 de DEMTS4: las renovaciones rechazadas a propósito en los escenarios.
- **Factura `in_1Ugrpx…` de DEMTS3:** sigue `open` en D1 porque la única conciliación (19:30) fue anterior al despliegue de `54c605ff` (19:41). La cerrará la próxima conciliación, manual o la diaria de las 09:17 UTC.
- **CI de `0bc88bd3`:** pruebas, Pages, vistas previas y panel de pruebas en verde. La comprobación «Workers Builds: podcastdelmigrante» es una conexión sobrante, explicada en el PR.

## Cierre de TEST confirmado (30-11 y 01-12-2026)

- **Conciliación automática del cron** (30-11-2026, 09:17:24 UTC): registrada en la auditoría con «facturas actualizadas 1». La factura `in_1Ugrpx…` de DEMTS3 pasó a `void`.
- **Verificador (01-12-2026, 01:20 UTC):**
  - 0 críticos;
  - 7 facturas pagadas;
  - neto antes de devoluciones 166.79 CAD y después 141.80 CAD;
  - diferencia con Stripe 0.00;
  - sin duplicados;
  - BIZ-001 a BIZ-005 protegidos.
- **Rama `claude/pagos-panel`:** se incorporó main tras el PR editorial #145 (`cf5107ba`), sin conflictos. Pruebas: 639 del sitio y 77 del panel, todas correctas.
- **Producción:** main no contiene código de pagos ni tablas de facturación.
- **Credenciales temporales:** la dirección puede revocarlas. Si después hiciera falta otra verificación en TEST, se crean nuevas con los mismos permisos mínimos.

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
