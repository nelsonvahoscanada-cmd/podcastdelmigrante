# Fase final del sistema financiero (Stripe): Perfil Empresarial Premium

**Fecha:** 05-12-2026. **Rama:** `claude/pagos-panel` (PR #143, en borrador, **sin fusionar**).

**Estado: producción NO activada.**
- Nada de este documento se ejecutó en modo real.
- Sin cobros reales, sin devoluciones reales y sin migraciones en producción.
- Las credenciales LIVE no se tocaron.

Complementa:
- `docs/pagos-produccion.md`: requisitos, permisos y activación;
- `docs/pagos-migracion-produccion.md`: migraciones.

---

## 1. Decisiones comerciales vigentes (Dirección, 05-12-2026)

| Concepto | Decisión |
|---|---|
| Producto | Perfil Empresarial Premium |
| Precio | **CAD $24.99 al mes** |
| Primer cobro | Inmediato, al contratar. **Sin prueba gratuita**, sin factura inicial de $0 y sin primer mes gratis |
| Meses 1 a 12 | Pagados (12 × $24.99) |
| Mes 13 | Gratuito, **una sola vez por contratación**, después de 12 mensualidades elegibles pagadas |
| Total de los primeros 13 meses | **$299.88** (comprobado en las pruebas: 29 988 centavos) |
| Impuestos | No se recauda GST/HST por ahora. La arquitectura queda lista para activarlo |
| Odoo | **Fuera del proyecto** (ver §11) |

**Pendientes de aprobación comercial:** ver §6. No se decidieron.

---

## 2. Mes 13 gratuito: arquitectura

### 2.1 Mecanismo elegido: cupón oficial de Stripe del 100 %, duración «once»

Cuando una suscripción completa su **12.ª mensualidad elegible pagada**:

1. El sistema pone en la suscripción el cupón `pdm-fidelidad-mes-13`:
   - 100 %, `duration=once`;
   - se aplica con `discounts[0][coupon]` en `POST /v1/subscriptions/{id}`.
2. En la renovación siguiente, Stripe emite la factura del mes 13 por **$0**:
   - queda **pagada sin cargo a la tarjeta**: sin PaymentIntent ni comisión;
   - esa factura es el **comprobante** del mes gratuito.
3. El cupón «once» desaparece solo después de usarse. Desde el mes 14 se vuelve a cobrar $24.99.
4. La suscripción **sigue `active`** todo el tiempo: el perfil, la miniweb y las estadísticas no cambian.

Todo ello es compatible con la versión de API `2025-01-27.acacia`, que se mantiene.
- En acacia, `subscription.discounts` llega como **identificadores**.
- Por eso el código pide `expand[]=discounts` para reconocer su propio cupón.

### 2.2 Alternativas evaluadas y descartadas

| Alternativa | Por qué no |
|---|---|
| Extender con `trial_end` | Cambia el estado a `trialing`, envía correos de «tu prueba termina» y contradice «sin prueba gratuita» |
| Pausar el cobro (`pause_collection`) | No emite factura pagada de $0 (no hay comprobante); el estado del cobro queda ambiguo |
| Saldo a favor del cliente (customer balance) | La factura no sale por $0 sino «pagada con saldo»; confunde la conciliación y el recibo |
| Calendario de suscripción (subscription schedule) | Más complejo; frágil ante devoluciones o disputas que retiran el beneficio |
| Código promocional | Lo podría usar o compartir el cliente; Checkout tiene `allow_promotion_codes=false` |

### 2.3 Qué es una «mensualidad elegible»

Una factura cuenta solo si cumple **todo** lo siguiente (`mensualidadesElegibles` en `functions/_lib/fidelidad.js`):

- es de **esa misma suscripción**, porque una recontratación empieza de cero;
- su estado es `paid`;
- su motivo es `subscription_create` o `subscription_cycle`, por lo que no cuentan las facturas manuales ni las de prorrateo;
- `amount_paid > 0` y `total − impuestos ≥ 2499`: **no cuentan las de $0**;
- no tiene ninguna devolución (`amount_refunded = 0`);
- no tiene disputa, salvo una disputa **ganada**;
- es **una por período** (`period_start`): un duplicado del mismo período no cuenta dos veces.

**Nunca cuentan:**
- las facturas anuladas (`void`);
- las incobrables (`uncollectible`);
- las abiertas o impagas;
- las de $0.

El número 12 está en `billing_settings.loyalty_required_payments`. Lo crea la 0008 y es configurable con auditoría.

### 2.4 Estados del beneficio (`billing_loyalty`, uno por suscripción)

```
(12 elegibles) → pendiente → aplicado → consumido   (nunca se revierte solo)
                     ↘           ↘
                      anulado ←───┘   (si deja de haber 12 antes de consumirse)
anulado → pendiente  (si vuelve a completar 12: misma fila, una sola concesión efectiva)
```

| Estado | Significado |
|---|---|
| `pendiente` | Decidido y registrado en D1; falta ponerlo en Stripe |
| `aplicado` | El cupón está en la suscripción: la próxima factura será de $0 |
| `consumido` | Se emitió la factura de $0 (`free_invoice_id`). Fin: **nunca dos veces** |
| `anulado` | Se retiró antes de usarse (devolución, disputa o cancelación) |

Garantías contra la duplicación:
- la clave primaria es la suscripción;
- `UPSERT` condicionado al estado;
- **claves de idempotencia** de Stripe:
  - `cupon-pdm-fidelidad-mes-13` para el cupón;
  - `fidelidad-mes13-{sub}-{n.º de anulaciones}` para la aplicación;
- antes de escribir, se lee la suscripción con `expand[]=discounts`; si el cupón ya está puesto, no se repite.

### 2.5 Permisos mínimos: quién escribe en Stripe

**Por defecto, el webhook del sitio NO escribe en Stripe.**
- Su clave es de solo lectura, salvo Checkout.
- El webhook decide y registra el beneficio en D1 (`pendiente`).

La **revisión horaria del panel** (cron `47 * * * *`, `revisionFidelidad`) lo pone o lo retira; la conciliación diaria (09:17 UTC) hace lo mismo como respaldo. Usan la clave del panel, que tiene Subscriptions Write y Coupons Write. Detalle, alertas y activación: `docs/pagos-cron-produccion.md`.

- `FIDELIDAD_STRIPE_DESDE_WEBHOOK=1` permite que el sitio lo haga en el momento. Solo debe definirse si su clave tiene esos permisos de escritura; **no se recomienda**.
- **Margen:** el cupón llega a Stripe como mucho ~1 h después de la 12.ª mensualidad; la renovación siguiente llega unos 30 días después.
- **Cron detenido:** el latido `fidelidad_revision_at` (más de 3 h sin revisión), `alerta_fidelidad_sin_aplicar` (pendiente más de 2 h, la emite el webhook del sitio) y el verificador lo marcan como CRÍTICO.
- **Mes 13 cobrado por error:** `alerta_critica_cobro_mes_gratuito`. Sin devolución automática: el mes gratuito pasa a la mensualidad siguiente (probado en el simulador).
- **Riesgo residual:** una devolución o disputa a menos de 1 h de la renovación del mes 13 puede dejar ese mes gratis. Favorece al cliente y queda la alerta `alerta_fidelidad_revision`.

### 2.6 Casos límite

| Caso | Comportamiento |
|---|---|
| Tarjeta rechazada y reintento | La mensualidad impaga no cuenta. Si Stripe la recupera, cuenta desde ese momento. El mes 13 llega cuando haya 12 elegibles |
| Reintentos agotados (8 en 2 semanas) | Stripe cancela la suscripción. El beneficio no consumido se **anula**, sin tocar la suscripción cancelada |
| Devolución **antes** del mes 13 | Esa mensualidad deja de contar. Con menos de 12, el beneficio se anula y se retira el cupón. Al completar 12 de nuevo, se concede otra vez una sola vez |
| Devolución **después** del mes gratuito | **No se revierte nada automáticamente**: alerta `alerta_fidelidad_revision` para revisión humana (decisión comercial pendiente, §6) |
| Disputa abierta o perdida | Igual que una devolución |
| Disputa ganada | La mensualidad vuelve a contar |
| Aviso de disputa perdido | La conciliación lista `/v1/disputes` y lo recupera |
| Cancelación programada (`cancel_at_period_end`) | No se aplica el cupón, que quedaría sin uso. Si el cliente reactiva, se aplica |
| Suscripción terminada | El beneficio no consumido se anula |
| Recontratación (nueva suscripción) | Cuenta desde cero (**decisión comercial pendiente**, §6) |
| Interrupción (`past_due` o `unpaid`) | No se aplica mientras no esté `active`. Lo ya pagado se conserva |
| Factura de $0 que no viene del beneficio | No cuenta. Alerta `alerta_factura_cero_inesperada` |
| Otro descuento ya puesto en la suscripción | No se reemplaza. Alerta `alerta_fidelidad_otro_descuento` |
| Cupón alterado en Stripe (no 100 % «once») | No se usa. Alerta crítica `alerta_critica_cupon_fidelidad` |
| Cortesías, fundadores e institucionales | **Imposible**: trigger `trg_billing_loyalty_guard` y `puedeCobrar` |
| Eventos repetidos o simultáneos | Idempotentes: una sola concesión y un solo `POST` (probado) |

### 2.7 Registro e historial

Auditoría (`billing_audit`), también reflejada en `membership_events`:
- `fidelidad_concedida`;
- `fidelidad_aplicada`;
- `fidelidad_mes_gratuito`;
- `fidelidad_anulada`;
- `fidelidad_retiro_pendiente`;
- las alertas anteriores.

`billing_disputes` guarda cada disputa con su estado real, leído de la API.

---

## 3. Panel de Facturación (admin)

Muestra:
- emprendedores activos;
- suscripciones pagadas;
- **mensualidades completadas** de cada suscripción;
- próximos cobros: **la renovación del mes 13 figura por $0** con la nota «mes gratuito»;
- **próximos al mes 13**: 10 o más elegibles, o ya aplicado;
- **beneficios concedidos, aplicados, consumidos y anulados**;
- **facturas de $0**;
- ingresos brutos cobrados, comisiones de Stripe y neto;
- devoluciones y pagos rechazados;
- conciliación automática con su resultado: disputas y mes 13 revisados.

Reglas contables:
- Ingresos = `Σ (total − impuestos)`, es decir, lo cobrado después de descuentos.
- **Una factura de $0 no suma ingresos**: se cuenta aparte y no requiere comisión.
- El descuento del mes 13 se muestra aparte (`descuentos_fidelidad`).

Separación de funciones:
- La aprobación financiera (pago al día) **no** publica nada.
- La publicación editorial de la miniweb sigue siendo una decisión aparte.
- Las cortesías, fundadores (BIZ-001 a BIZ-005) e institucionales siguen protegidos.

---

## 4. Implementación (archivos)

| Archivo | Cambio |
|---|---|
| `db/directorio/0008_fidelidad_mes13.sql` | Nuevo, no destructivo. Crea `billing_loyalty`, `billing_disputes`, índices, el trigger de protección y el parámetro 12 |
| `functions/_lib/fidelidad.js` | Nuevo. Elegibilidad, cupón, aplicar, anular, consumir y disputas |
| `functions/_lib/pagos.js` | Webhook: mes 13 y disputas. Se añade el evento `charge.dispute.updated` (15 en total). La conciliación incluye disputas y mes 13. Condiciones v3 con el texto del mes 13 |
| `functions/_lib/stripe.js` | Permite `expand[]=discounts` en suscripciones |
| `admin-worker/src/facturacion.js` y `public/` | Fichas, sección «Mes 13 gratuito», columnas y detalle |
| `js/directorio/pago.js` y `pago.html` | Condición «Beneficio de fidelidad: mes 13 gratis» antes de pagar |
| `scripts/pagos-test/verificador.mjs` | Estructura de 0008, ingresos netos de descuentos y coherencia del mes 13 |
| `tests/pagos-fidelidad.test.mjs` | 18 pruebas nuevas, más ajustes en las existentes |

---

## 5. Pruebas (solo simulador TEST; ninguna credencial real)

- Sitio: `node --no-warnings --test --test-concurrency=1 tests/*.test.mjs` da **667/667**.
- Panel: `node --no-warnings --test admin-worker/test/*.test.js` da **77/77**.
- Artículos, perfiles y colaboradores (`--check`): OK.

La cobertura nueva incluye:
- cobro inicial de $24.99 sin prueba, cupón ni $0;
- 12 pagos elegibles;
- mes 13 automático, sin cargo y con factura de $0;
- meses 14 a 25 cobrados y total de $299.88;
- tarjeta rechazada, reintento y recuperación;
- duplicados y facturas de $0 ajenas;
- devoluciones antes y después;
- disputas abierta, ganada y perdida, y la recuperada por conciliación;
- cancelación, reactivación y recontratación;
- protección de cortesías y cupón alterado;
- otro descuento;
- conciliación de un aviso perdido;
- panel e ingresos;
- seguridad del webhook (firma, modo real y pagos cerrados);
- migración 0008 repetible;
- páginas bilingües intactas;
- reintento tras un guardado fallido;
- renovación a $0 en el panel;
- condiciones v3;
- permisos mínimos (el sitio no escribe; el panel aplica y retira).

### 5.1 Prueba integral con la API real de Stripe TEST y relojes de prueba

Script: `scripts/pagos-test/escenario-mes13.mjs`. Ver el plan con `--plan`; ejecutarlo con `--ejecutar [--devolucion] [--informe RUTA.md]`.

- **Escenario A:** 12 cobros de $24.99 CAD con cargo; el sitio deja el beneficio `pendiente` y la revisión horaria pone el cupón; el mes 13 sale por $0.00 sin cargo ni intento de pago y siguen 12 cargos; el mes 14 vuelve a $24.99; total de 13 meses $299.88; un solo mes gratis.
- **Escenario B (`--devolucion`):** devolución de prueba de la 7.ª mensualidad, retiro del cupón, mes 13 cobrado (12.ª elegible) y mes 14 por $0.
- **Base:** SQLite local en memoria. Nunca toca D1 de Cloudflare.
- **Limpieza:** se borran los relojes de prueba, y con ellos clientes y suscripciones.
- **Estado:** **no ejecutado todavía**. La clave TEST anterior (`automatizacion-test`) está revocada y hace falta una nueva, restringida, de modo TEST:
  - **Write:** Test clocks, Customers, PaymentMethods, Subscriptions, Coupons, Refunds;
  - **Read:** Prices, Products, Invoices, Charges, Balance, PaymentIntents, Disputes;
  - se guarda como secreto de red de `api.stripe.com` en el entorno de la sesión, nunca en el chat.

---

## 6. Condiciones comerciales PENDIENTES de aprobación (propuesta, no decidida)

| # | Tema | Propuesta para decidir | Implementado hoy |
|---|---|---|---|
| 1 | **Renovación desde el mes 14** | Continúa a $24.99 CAD al mes, renovación automática mensual, sin nuevo mes gratis | Así funciona (un beneficio por contratación) |
| 2 | **Permanencia** | Sin permanencia mínima: se puede cancelar en cualquier momento, con efecto al final del período pagado | Texto actual: «Sin permanencia mínima» |
| 3 | **Cancelación** | Desde el portal de Stripe, al final del período. Si se cancela antes del mes 13, no hay compensación del mes no disfrutado | El beneficio se anula |
| 4 | **Devoluciones** | Solo la política vigente (100 % del primer pago si no se aprueba la empresa, dentro de 30 días). Ninguna devolución prorrateada de mensualidades | Panel: solo el primer pago |
| 5 | **Recontratación** | Los pagos de una contratación anterior **no se acumulan** | Cuenta desde cero |
| 6 | **Devolución o disputa perdida después del mes gratuito** | No reclamar el mes gratuito; revisión humana caso por caso | Alerta, sin reversión |
| 7 | **Devolución parcial** | Una mensualidad con cualquier devolución deja de contar | Así funciona |
| 8 | **Cambio de precio futuro** | Aviso previo de 30 días por correo; quienes estén en curso conservan el mes 13 | Sin implementar (no aplica aún) |
| 9 | **Impuestos** | Mientras no se recaude GST/HST, ¿se mantiene «+ impuestos aplicables» en `pago.html` y en las condiciones? Alternativa: «Precio final: no se cobran impuestos adicionales por ahora» | Texto actual: «+ impuestos aplicables» |
| 10 | **Comportamiento fiscal del precio LIVE** | Si en el futuro se recauda, ¿$24.99 con impuestos **aparte** (Exclusive) o **incluidos** (Inclusive)? Solo se fija una vez por precio (§8.6) | Por verificar en Stripe |

Las respuestas deben fijarse antes de publicar los textos legales (§7).

---

## 7. Textos legales

**Auditoría:**
- `/terminos` (actualizado el 19-10-2026) **no menciona** pagos, suscripción, Stripe ni el Premium. La sección 6 dice que los servicios comerciales se acordarán por separado.
- `/privacidad` (actualizado el 03-11-2026) **no menciona** a Stripe ni datos de facturación. Sus proveedores son Cloudflare, Resend y Google.
- Ambas páginas deben ampliarse **antes** de abrir los pagos reales.

**Borradores preparados (no publicados):**
- `borrador-premium-terminos-privacidad-es.md`, en español;
- `borrador-premium-terms-privacy-en-ca.md`, en inglés canadiense.

Por la regla del repositorio (`tests/publicacion.test.mjs`), los borradores legales **no** se guardan en este repositorio público. Van en el repositorio privado `podcastdelmigrante-interno`, en la carpeta `legal/`.

**Incidente (05-12-2026):** el commit `7084bc5a` los subió por error a esta rama pública; la prueba de CI lo detectó y `2f886b0b` los retiró unos 3 minutos después. No contienen secretos, credenciales ni datos personales. Siguen visibles en el historial de la rama porque no se reescribió (requiere autorización), y no llegarán a `main` con la fusión «squash». El informe completo está en el repositorio privado: `auditorias/incidente-borradores-premium-2026-12-05.md`.

Requieren:
1. las decisiones del §6;
2. revisión de un abogado. Para Quebec conviene una revisión específica: Ley 25 y la Ley de protección del consumidor sobre contratos de servicios recurrentes;
3. la autorización de la Dirección para publicarse.

---

## 8. Configuración manual en Stripe (instrucciones exactas para la Dirección)

> Nunca pegar claves en el chat, el correo, GitHub ni archivos. Se guardan solo como secretos en Cloudflare.

### 8.1 Recibos de pagos exitosos y de devoluciones

**Settings → Business → Customer emails** (modo real activado):
- **Successful payments:** activado.
- **Refunds:** activado.
- **Payments → Send finalized invoices and credit notes to customers:** activado. Así el cliente recibe también la factura de $0 del mes 13 como comprobante.
- **Prueba:** usar «Send test email» a un correo propio y revisar el nombre comercial, el logotipo y el correo de soporte `eradioglobal@gmail.com`.

### 8.2 Enlaces seguros para actualizar la tarjeta

**Settings → Billing → Subscriptions and emails → Manage failed payments:**
- **Send emails when card payments fail:** activado.
- **Use a link to a Stripe-hosted page:** activado. El correo lleva un enlace seguro para actualizar la tarjeta.
- **Send emails about expiring cards:** activado.

El portal ya está configurado por Diana con la opción de actualizar el método de pago.

### 8.3 Comunicaciones de la suscripción

**Settings → Billing → Subscriptions and emails → Customer emails:**
- **Send reminders about upcoming renewals:** activado. Hacerlo con 7 días de antelación.
  - Nota: antes del mes 13, el aviso mostrará $0.00. Es correcto.
- **Send a confirmation when a subscription is canceled:** activado si la opción está disponible.

### 8.4 Recordatorio de fin de prueba

**No aplica:** el Premium no tiene prueba gratuita. Dejar «Send a reminder when a free trial is ending» **desactivado**.

El mes 13 usa un cupón, no una prueba, así que nunca genera ese correo.

### 8.5 Claves restringidas LIVE (permisos mínimos)

**Developers → API keys → Create restricted key.** Todo lo no listado queda en **None**.

**Clave del sitio** (`rk_live_…`, secreto `STRIPE_SECRET_KEY` de Cloudflare Pages, Production):

| Recurso | Permiso |
|---|---|
| Checkout Sessions | Write |
| Customers | Read |
| Subscriptions | Read |
| Invoices | Read |
| Charges | Read |
| PaymentIntents | Read |
| Balance (Balance transactions) | Read |
| Disputes | Read |

**Clave del panel** (`panel-facturacion-live`, `rk_live_…`, secreto del Worker `podcastdelmigrante-admin`):

| Recurso | Permiso |
|---|---|
| Subscriptions | **Write** (cancelar o reactivar al final del período, cancelación inmediata al devolver, poner o retirar el cupón del mes 13; incluye la lectura) |
| Charges and Refunds | **Write** (devolución del primer pago; incluye leer cargos y comisiones) |
| Coupons | **Write** si el panel crea el cupón `pdm-fidelidad-mes-13` la primera vez; **Read** si la Dirección lo crea a mano (§8.8) |
| Invoices | Read |
| PaymentIntents | Read |
| Balance | Read |
| Disputes | Read |
| Checkout Sessions | None (el panel no crea ni consulta sesiones) |
| Customers | None (el panel no llama a la API de clientes) |

- Activar la **aprobación humana de devoluciones** para esta clave, si Stripe la ofrece en la cuenta.

**Ninguna de las dos claves necesita** Customer portal, Products, Prices, Payment Links, Promotion codes, Webhook Endpoints, Events, Files ni Tax:
- el portal se abre con el enlace de acceso sin código del Dashboard (`STRIPE_PORTAL_LOGIN_URL`) y el código nunca crea sesiones del portal (`/v1/billing_portal/sessions`);
- el precio se pasa por su identificador (`STRIPE_PRICE_ID`) al crear el Checkout; el código no lee productos ni precios en producción;
- los webhooks no consultan `/v1/events`: releen cada objeto por su recurso.

Revisión de código del 05-12-2026: lista completa de llamadas en `functions/_lib/pagos.js`, `functions/_lib/fidelidad.js` y `admin-worker/src/` (el panel no llama a Stripe fuera de esas funciones).

### 8.6 Comprobar el comportamiento fiscal del precio LIVE (sin crear otro)

**Product catalogue → Perfil Empresarial Premium → precio `price_1UhgY82YP6njtwDVQ6ll5XY0`.** Revisar «Include tax in price»:

- **Sin definir** (unspecified): mientras no se recaude, no tiene efecto.
  - Al activar Stripe Tax, se fija **una sola vez** con «Exclusive» (impuestos aparte) o «Inclusive», según el §6 punto 10.
  - Se fija editando el precio, sin crear uno nuevo.
- **Ya fijado:** anotar el valor y comunicarlo. No crear un precio duplicado.

Mientras `STRIPE_AUTOMATIC_TAX` no esté definido, el sistema no pide impuestos y las facturas salen por $24.99.

### 8.7 Webhook LIVE: lista exacta de eventos

**Developers → Webhooks → Add destination:**
- URL: `https://podcastdelmigrante.com/pagos/webhook`;
- versión: `2025-01-27.acacia`;
- payload: *Snapshot*;
- solo eventos de la cuenta.

Los 15 eventos (exactamente `EVENTOS` de `functions/_lib/pagos.js`):

```
checkout.session.completed
checkout.session.expired
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
invoice.finalized
invoice.paid
invoice.payment_failed
invoice.payment_action_required
invoice.voided
invoice.marked_uncollectible
charge.refunded
charge.dispute.created
charge.dispute.updated
charge.dispute.closed
```

El secreto `whsec_…` se guarda como `STRIPE_WEBHOOK_SECRET` en Production.

El webhook de TEST también debe recibir `charge.dispute.updated`: añadirlo en el destino de prueba.

### 8.8 Cupón del mes 13

Por defecto lo crea el panel la primera vez, con la clave de idempotencia y Coupons Write.

Alternativa manual, en **Product catalogue → Coupons → Create**:
- ID `pdm-fidelidad-mes-13`;
- nombre «Fidelidad: mes 13 gratuito»;
- **100 %**;
- **Once**;
- sin fecha de caducidad ni límite de canjes;
- sin código promocional.

Si alguien lo modifica, el sistema deja de usarlo y alerta.

---

## 9. Cloudflare, variables, bases, webhooks y separación TEST/LIVE

| Elemento | TEST (hoy) | LIVE (pendiente) |
|---|---|---|
| Base D1 | `podcastdelmigrante-directorio-test` | `podcastdelmigrante-directorio` (sin tablas `billing_*` todavía) |
| Pages | Variables de vista previa | Production: sin `PAGOS_ABIERTOS`, por lo que los pagos están cerrados (503) |
| Panel | `podcastdelmigrante-admin-pruebas`, con crons 09:17 UTC (diario) y `47 * * * *` (mes 13) | `podcastdelmigrante-admin`: crons **preparados y comentados** en `wrangler.toml` (requisito 15) y sin conexión a Facturación |
| Código | `LIVE_MODE_ALLOWED=false`, `PAGOS_MODO=test` | PR propio y autorizado |
| Webhook | Destino de prueba | Por crear (§8.7) |

Protecciones contra un cargo accidental (todas activas):
1. `LIVE_MODE_ALLOWED=false`;
2. `PAGOS_MODO` debe ser `test`;
3. los eventos y sesiones `livemode` se rechazan;
4. `PAGOS_ABIERTOS` sin definir en Production;
5. los pagos solo se hacen con un enlace firmado del panel;
6. las cortesías y protegidos se bloquean por trigger.

**Credenciales temporales (revocadas):**
- La clave `automatizacion-test` responde 401 `api_key_expired`.
- El token `d1-lectura-pruebas` responde «Invalid API Token».
- **Ningún código ni flujo depende de ellas**: solo las usaban los scripts manuales de `scripts/pagos-test/` con variables locales.
- Queda pendiente borrar sus *secretos de red* guardados en el entorno de la sesión de Claude: claude.ai → Settings → entorno → Network secrets. Opcionalmente, quitar `api.stripe.com` de la lista de hosts permitidos.

---

## 10. Plan exacto de integración LIVE (cada paso requiere autorización expresa)

1. **Aprobar** las condiciones del §6 y los textos del §7. Publicar los textos legales aprobados en `/terminos` y `/privacidad` con un PR propio.
2. **Stripe (Dirección):** §8.1 a §8.8. Comprobar la configuración de Diana: portal, Smart Retries y correo de soporte.
3. **Copia de seguridad:** marcador de Time Travel de D1 de `podcastdelmigrante-directorio`, anotado.
4. **Fusionar el PR #143** con `PAGOS_ABIERTOS` sin definir: el código queda desplegado y los pagos cerrados.
5. **Migraciones en producción**, en orden, con la verificación previa y posterior de `docs/pagos-migracion-produccion.md`:
   - 0006, después 0007 y después 0008;
   - esperado: 11 tablas `billing_*`, 4 triggers, 5 protegidos y 0 movimientos.
6. **Secretos en Production (Pages):**
   - `PAGOS_DB`;
   - `STRIPE_SECRET_KEY` (clave del sitio, §8.5);
   - `STRIPE_WEBHOOK_SECRET`;
   - `STRIPE_PRICE_ID=price_1UhgY82YP6njtwDVQ6ll5XY0`;
   - `STRIPE_PORTAL_LOGIN_URL`;
   - `PAGOS_SITE_ORIGIN=https://podcastdelmigrante.com`;
   - `PAGOS_MODO=live`;
   - **no** definir `FIDELIDAD_STRIPE_DESDE_WEBHOOK` ni `STRIPE_AUTOMATIC_TAX`.
7. **PR del panel de producción:**
   - Facturación conectada (`PAGOS_DB`, clave del panel);
   - **crons diario 09:17 UTC y horario `47 * * * *`** (descomentar el bloque preparado; `docs/pagos-cron-produccion.md`);
   - Access y `BILLING_ADMIN_EMAILS`.
8. **PR que habilita el modo real** (`LIVE_MODE_ALLOWED=true`), revisado.
9. **Apertura controlada:**
   - `PAGOS_ABIERTOS=1`;
   - **un pago real de $24.99 de la propia empresa**;
   - comprobar el recibo, el webhook, la comisión, el panel y la conciliación;
   - **devolverlo desde el panel**;
   - verificador en solo lectura.
10. Abrir la venta. Revisar la auditoría diaria durante la primera semana.

**Reversión:** `docs/pagos-produccion.md` §8.
- Quitar `PAGOS_ABIERTOS` cierra los cobros en minutos.
- Nunca borrar registros financieros.
- Para la 0008, antes de cualquier beneficio real, sus comandos de vuelta atrás.

---

## 11. Odoo

Odoo queda **fuera del proyecto**. Se revisó el repositorio:
- no hay código, configuración, documentos ni pruebas que lo mencionen;
- no hay nada que retirar del plan técnico.

No se borró ninguna credencial ni recurso externo de Odoo que pudiera existir fuera del repositorio. Hacerlo requiere autorización.
