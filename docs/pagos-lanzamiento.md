# Perfil Empresarial Premium: seguridad financiera y procedimiento definitivo de lanzamiento

**Fecha:** 06-12-2026. **Estado:** preparado, **nada ejecutado en producción**.
Cada paso del §3 requiere la **autorización expresa** de la Dirección, en el orden indicado. Ningún paso se adelanta.

Documentos relacionados: `docs/pagos-fase-final-2026-12.md` (arquitectura, §8 configuración de Stripe), `docs/pagos-migracion-produccion.md`, `docs/pagos-cron-produccion.md`, `docs/pagos-produccion.md`. Condiciones comerciales para aprobar: repositorio privado, `legal/borradores/10-premium-condiciones-para-aprobacion.md`.

---

## 1. Auditoría técnica (FASE 1), 06-12-2026

| Verificación | Resultado |
|---|---|
| PR #143 al día con `main` (`2d5778b5`) | Sí, sin conflictos |
| Compatibilidad ES/EN | e2e i18n (todos los dispositivos), `planes-directorio`, menú y `nelson-premium` en verde sobre la compilación local. Comprobación de páginas generadas (artículos, perfiles, colaboradores) en verde |
| Pruebas | Sitio 670/670, panel 78/78 |
| Mes 13 tras 12 pagos | 21 pruebas en `tests/pagos-fidelidad.test.mjs`: 12 cobros, factura de $0, sin cobro en el mes 13, precio normal en el 14; reaplicación tras retiro manual; retiro por devolución o disputa; cobro indebido → el mes gratis pasa al siguiente (13 cobros en 14 meses); latido del cron |
| Perfiles fundadores, cortesía e institucionales | `puedeCobrar()` rechaza `PREMIUM_GIFT`, cortesías activas y todo `billing_protected` (`fundador`, `cortesia`, `institucional`); además un disparador de D1 impide el enlace de pago («cobro no permitido»). Pruebas en `pagos`, `pagos-intentos`, `pagos-concurrencia` y `admin-worker/test/membresias` |
| Cobros duplicados | Un enlace de pago por solicitud, sesión de Checkout con clave idempotente, una suscripción por membresía, eventos de webhook deduplicados por `stripe_event_id`. Pruebas en `pagos-idempotencia` y `pagos-concurrencia` |
| Operaciones financieras bloqueadas en producción | `main` no contiene el código de pagos: `/pago` y `/pagos/*` responden 404 y `POST /pagos/checkout` 405. El panel de producción no tiene código de facturación ni crons. En el código del PR, además: ver §2.4 |
| Referencias a «primer mes gratis» | Ninguna (repositorio público y borradores privados) |

---

## 2. Seguridad financiera (FASE 3)

### 2.1 Autorización humana de las devoluciones

Solo existe **una** llamada a `/v1/refunds` en el código de producción: `devolverPrimerPago()` en `functions/_lib/pagos.js`. Para ejecutarla hace falta **todo** esto:

1. Iniciar sesión en el panel con **Cloudflare Access**.
2. Tener el rol `admin` **y** que el correo figure en el secreto `BILLING_ADMIN_EMAILS` (`canManageBilling`). Sin eso, el panel responde 403.
3. Escribir a mano el identificador exacto `MEM-…` de la membresía y un motivo.
4. La factura debe ser el **primer pago**, dentro de los **30 días**, y no haber sido devuelta antes.

Protecciones contra devoluciones duplicadas:
- comprobación previa en `billing_refunds` y en `amount_refunded` (`ya_devuelto`);
- clave idempotente `devolucion-<factura>-<importe>`: un doble clic o un reintento devuelve **la misma** devolución de Stripe;
- si Stripe pide aprobación adicional (`approval_required`), el panel informa `aprobacion_pendiente` y no reintenta.

Auditoría: cada devolución queda en `billing_audit` (quién, cuándo, motivo, importe) y en el historial de la membresía. La devolución que llega por webhook se registra con `INSERT OR IGNORE`, sin duplicar.

**Propuesta: un único administrador financiero autorizado.**
- `BILLING_ADMIN_EMAILS` en el Worker `podcastdelmigrante-admin` con **un solo correo**, elegido por la Dirección.
- Se guarda como **secreto** en Cloudflare (Workers → `podcastdelmigrante-admin` → Settings → Variables and Secrets → tipo *Secret*), nunca en archivos ni en GitHub.
- Con ese correo: cancelar, reactivar, devolver, conciliar y ajustes. El resto de administradores solo **ven** la facturación.
- Un segundo correo de respaldo solo si la Dirección lo decide por escrito.

### 2.2 Separación de credenciales TEST y LIVE

| Dónde | Clave | Base de datos |
|---|---|---|
| Pages `podcastdelmigrante` → **Production** | LIVE restringida `pagos-sitio-live` (`STRIPE_SECRET_KEY`, secreto) | `podcastdelmigrante-directorio` `de6b6950…` (sin tablas de facturación aún) |
| Pages → **Preview** | TEST | Base de pruebas |
| Worker `podcastdelmigrante-admin` (producción) | LIVE restringida `panel-facturacion-live` (secreto) | `de6b6950…` (aún sin `PAGOS_DB`) |
| Worker `podcastdelmigrante-admin-pruebas` | TEST | `b5dc23a4…` (pruebas) |

Barreras en el código que impiden mezclarlas:
- `keyMode()` distingue `sk_/rk_test_` de `sk_/rk_live_`. Con `LIVE_MODE_ALLOWED=false`, toda llamada con una clave LIVE falla antes de salir (`modo_real_desactivado`).
- `PAGOS_MODO` solo acepta `"test"` en el sitio y en el panel.
- El webhook rechaza eventos `livemode` y las sesiones o suscripciones `livemode` se rechazan.
- Los registros guardan `livemode` en cada fila (eventos, facturas, devoluciones, disputas, beneficios).
- Los scripts de `scripts/pagos-test/` (verificador y escenario del mes 13) **se niegan a funcionar con claves LIVE**, incluso tras el lanzamiento.

### 2.3 Idempotencia y auditoría (resumen)

| Operación | Clave idempotente / deduplicación |
|---|---|
| Checkout | por enlace de pago |
| Evento de webhook | `stripe_event_id` único |
| Cupón del mes 13 | `fidelidad-mes13-<suscripción>-<n.º de aplicaciones>` |
| Devolución | `devolucion-<factura>-<importe>` |
| Cancelar / reactivar | por membresía y acción |

### 2.4 Barreras de modo real que el PR de activación debe cambiar

El PR #143 se fusiona **con todas las barreras activas**. El modo real se habilita después en un **PR independiente y pequeño**, que solo toca esto:

| Archivo | Línea aprox. | Cambio |
|---|---|---|
| `functions/_lib/stripe.js` | 22 | `LIVE_MODE_ALLOWED = true` |
| `functions/_lib/pagos-env.js` | 36 | `PAGOS_MODO` admite `"test"` o `"live"`, y la clave debe coincidir con el modo |
| `functions/_lib/pagos.js` | 349 y 623 | aceptar `livemode` solo si `PAGOS_MODO === "live"` (y rechazar TEST en ese caso) |
| `functions/_lib/pagos.js` | 677 | guardar `livemode` real en `billing_customers` (hoy fijo a 0 en la ruta de suscripción; la de Checkout, línea 495, ya lo guarda) |
| `functions/pagos/webhook.js` | 35 | aceptar `event.livemode` solo con `PAGOS_MODO === "live"` |
| `admin-worker/src/facturacion.js` | 54–58 | `billingConfig` admite `"live"` con clave LIVE |
| `admin-worker/src/index.js` | 253 | etiqueta `modo: "prueba"` → según `PAGOS_MODO` |
| `admin-worker/wrangler.toml` | — | descomentar `[triggers]` y añadir `PAGOS_DB` (puede ir en el PR del panel) |
| `scripts/pagos-test/*` | — | **sin cambios**: siguen solo en TEST |

Con pruebas nuevas: modo cruzado (clave TEST con `PAGOS_MODO=live` y al revés) rechazado. Aun fusionado este PR, nada se cobra mientras `PAGOS_ABIERTOS` no valga `1`.

---

## 3. Procedimiento definitivo de lanzamiento (FASE 4)

> Leyenda: 🧑 la Dirección en un panel; 🤖 el equipo técnico; ✅ punto de control que debe pasar antes de seguir.

### Paso 0. Aprobaciones previas (🧑)
- Condiciones comerciales marcadas en `10-premium-condiciones-para-aprobacion.md`.
- Revisión legal de los borradores 08 y 09 (incluida Quebec).
- Correo del administrador financiero único.
- Configuración de Stripe del `pagos-fase-final-2026-12.md` §8 (correos, portal, cupón, `tax_behavior` del precio LIVE).

### Paso 1. Respaldo de producción (🤖 con autorización)
- Procedimiento completo (copia exportable, sha256, integridad, prueba de restauración): `pagos-runbook-produccion.md` §2.
- `npx wrangler d1 time-travel info podcastdelmigrante-directorio` → anotar el **bookmark** en el informe del lanzamiento.
- ✅ El bookmark existe. Restaurar sería: `npx wrangler d1 time-travel restore podcastdelmigrante-directorio --bookmark=<bookmark>`.

### Paso 2. Migraciones de D1 (🤖 con autorización)
- Aplicar en orden `db/directorio/0006_facturacion.sql`, `0007_suscripcion_contratada.sql` y `0008_fidelidad_mes13.sql`, con las comprobaciones previas y posteriores de `docs/pagos-migracion-produccion.md`.
- Son aditivas: **no borran ni modifican datos históricos**.
- ✅ Tablas `billing_*` presentes; conteo de membresías y negocios igual que antes.

### Paso 3. Fusión del PR #143 (🧑 autoriza, 🤖 ejecuta)
- Fusión «squash», con las barreras de modo real activas y `PAGOS_ABIERTOS` sin definir.
- ✅ Tras el despliegue: `/pago` muestra «pagos cerrados»; `POST /pagos/webhook` responde 503; el sitio bilingüe sigue igual (e2e i18n contra producción).

### Paso 4. Variables pendientes (🧑 en Cloudflare; nunca en el chat)
- **Pages `podcastdelmigrante` → Production:**
  - binding D1 `PAGOS_DB` → `podcastdelmigrante-directorio`;
  - `STRIPE_PRICE_ID = price_1UhgY82YP6njtwDVQ6ll5XY0` (precio LIVE);
  - `STRIPE_PORTAL_LOGIN_URL` (enlace de inicio de sesión del portal LIVE);
  - `PAGOS_SITE_ORIGIN = https://podcastdelmigrante.com`;
  - `PAGOS_ABIERTOS` **sin definir** o `0`.
  - Ya guardado: `STRIPE_SECRET_KEY` (LIVE restringida).
- **Worker `podcastdelmigrante-admin`:** `BILLING_ADMIN_EMAILS` (secreto, un correo). `PAGOS_DB` y crons llegan con el PR del panel (paso 5).
- ✅ Mientras las barreras sigan activas, el panel muestra la configuración incompleta y no llama a Stripe.

### Paso 5. PR independiente de activación del modo real (🤖 prepara, 🧑 autoriza la fusión)
- Contenido: §2.4 + `PAGOS_MODO=live` en Pages Production y en el panel.
- ✅ Pruebas en verde; vista previa sigue en TEST; producción sigue cerrada (`PAGOS_ABIERTOS` ≠ `1`).

### Paso 6. Webhook LIVE con los 15 eventos (🧑 en Stripe, modo real)
- **Developers → Webhooks → Add endpoint:** URL `https://podcastdelmigrante.com/pagos/webhook`, versión `2025-01-27.acacia`, carga *Snapshot*.
- Eventos: `checkout.session.completed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.voided`, `invoice.marked_uncollectible`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`.
- Copiar el *Signing secret* directamente a Pages → Production → `STRIPE_WEBHOOK_SECRET` (*Secret*).

### Paso 7. Pruebas de seguridad e integración en producción (🤖, sin cobrar)
- `GET /pagos/webhook` → 405; `POST` sin firma → 400. Con las ventas cerradas el webhook **sigue funcionando** (PR #148); responde 503 solo si falta configuración.
- «Send test webhook» desde Stripe → registrado en `billing_events` y sin efectos.
- Panel: «Revisión horaria del mes 13 al día» tras la primera hora; la conciliación diaria aparece en la auditoría.
- Membresía de cortesía o fundador: el panel **no** genera enlace de pago.

### Paso 8. Primer pago real controlado y conciliación (🧑 autoriza, la empresa paga)
1. `PAGOS_ABIERTOS=piloto` y `PAGOS_PILOTO=SOL-…` (solo la solicitud interna) en Pages Production (nuevo despliegue). Detalle en `pagos-runbook-produccion.md` §7.
2. Membresía de prueba interna de eRadio Global Corp.: enlace de pago → pagar **CAD $24.99** con una tarjeta de la empresa.
3. ✅ Factura pagada en Stripe y en el panel; recibo por correo; suscripción `al_dia`.
4. Devolución desde el panel por el administrador financiero → ✅ devolución en Stripe, recibo de devolución, auditoría.
5. Conciliar desde el panel y ejecutar el verificador en modo lectura → ✅ sin diferencias.
6. Si algo falla: `PAGOS_ABIERTOS=0` de inmediato (paso 9).
7. Cerrar el piloto: borrar `PAGOS_ABIERTOS` y `PAGOS_PILOTO`.

### Paso 9. Reversión (en cualquier momento)
| Nivel | Acción | Efecto |
|---|---|---|
| 1 | `PAGOS_ABIERTOS=0` en Pages | Nadie nuevo puede pagar; las suscripciones existentes siguen en Stripe |
| 2 | Desactivar el endpoint del webhook en Stripe | **Evitar**: Stripe no reenvía solo los eventos del intervalo desactivado; hay que reenviarlos a mano y conciliar (`pagos-runbook-produccion.md` §9) |
| 3 | Revertir el PR de activación | Vuelven las barreras: cualquier llamada LIVE falla antes de salir |
| 4 | Comentar `[triggers]` del panel | Paran los crons; los beneficios pendientes quedan en D1 |
| 5 | Restaurar D1 con el bookmark del paso 1 | **Último recurso**: pierde todo lo escrito después |

Las suscripciones activas se pausan o cancelan desde Stripe solo con decisión expresa de la Dirección.

### Paso 10. Apertura comercial (🧑 autoriza)
- PR de contenido: páginas de precio (ES y EN) con el texto del mes 13 y la redacción de impuestos aprobada (opción A, condición 9); `/terminos` y `/privacidad` con los textos revisados.
- Redacción de impuestos: hoy dice «+ impuestos aplicables» en `planes-directorio.html`, `pago.html`, `registra-tu-empresa.html`, `invitacion.html`, `quien-puede-ayudarte.html`, `perfil-nelson-vahos.html`, `js/businesses.js` y `en/business-directory.html`, y en `condiciones().impuestos` de `functions/_lib/pagos.js` (texto que se muestra **antes de pagar**). Todo pasa a: «Precio final CAD $24.99. Hoy no se cobran impuestos adicionales; si eso cambia, te avisaremos antes» / "Final price CAD $24.99. No additional taxes are charged at this time; we will notify you before this changes." Si se regeneran páginas (`build-profile-pages`), en el mismo PR.
- ✅ e2e i18n y de páginas de precio contra la vista previa; después, contra producción.
- Anuncio comercial.

---

## 4. Imprescindible para abrir las ventas frente a mejoras posteriores (actualizado el 06-12-2026)

Regla: **ninguna mejora retrasa el lanzamiento.** Las mejoras van en ramas y PR propios, después del paso 10, y cada una con su autorización.

### 4.1 Imprescindible (bloquea la apertura)

| # | Tarea | Quién | Estado |
|---|---|---|---|
| 1 | Revisión jurídica y fiscal de los borradores 08 y 09 | 🧑 | Pendiente |
| 2 | Correo del administrador financiero único (`BILLING_ADMIN_EMAILS`) | 🧑 | Pendiente |
| 3 | Ajustes de Stripe en modo real (§5, punto 3) | 🧑 | Pendiente |
| 4 | Revocar la clave `escenario-mes13-temporal` y su secreto de red | 🧑 | En curso (la Dirección lo anunció el 06-12-2026) |
| 5 | Pasos 1 a 9 del §3 (respaldo, migraciones 0006–0008, fusión del PR #143, variables, PR de modo real, webhook LIVE, pruebas, primer pago real y devolución) | 🤖/🧑 | Preparado |
| 6 | Paso 10: redacción de impuestos opción A en todas las páginas **y** en `condiciones().impuestos`; texto del mes 13; `/terminos` y `/privacidad` | 🤖 prepara, 🧑 aprueba | Preparado para redactar tras la revisión jurídica |
| 7 | Operación manual de impagos al principio: el panel marca `gracia_vencida`; el administrador usa «Suspender» y, si procede, pasa la miniweb a ficha básica a mano | 🧑 | Ya disponible en el PR #143 |

### 4.2 Mejoras posteriores (no bloquean)

| Mejora | Dónde | Estado |
|---|---|---|
| Suspensión automática por impago (aviso, suspensión, reactivación, bloqueos) | Rama `claude/pagos-suspension-impago`, `docs/pagos-suspension-impago.md`, migración aditiva `0009` | Desarrollada y probada en local; falta validación en la base de PRUEBAS (con autorización) y PR propio **después** del PR #143. Interruptor apagado por defecto |
| Conversión automática miniweb → ficha básica y restauración | `docs/miniweb-ficha-basica-analisis.md` | Solo análisis; requiere aprobación |
| Stripe Tax y precio «Exclusive» (condición 10) | Stripe + PR de textos | Cuando lo indique la revisión fiscal |
| Webhook de TEST con `charge.dispute.updated` | Stripe (TEST) | Recomendado, no bloquea producción |
| Miniwebs en inglés | `docs/i18n-borradores-miniwebs-en.md` | Borradores |

---

## 5. Intervenciones manuales pendientes de la Dirección (actualizado el 06-12-2026)

**Ya hecho y verificado por la Dirección (no repetir):** recibos de pagos y de devoluciones; avisos de tarjetas por vencer y de pagos fallidos; recordatorio de renovación 7 días antes; recordatorio de fin de prueba desactivado; las dos claves LIVE guardadas; Coupons en escritura en la clave del panel (el panel crea el cupón del mes 13). Condiciones comerciales: aprobadas preliminarmente (documento privado n.º 10).

**Pendiente:**
1. Revisión jurídica y fiscal de los borradores 08 y 09 (marcas [REVISIÓN JURÍDICA] y [REVISIÓN FISCAL]).
2. Correo del administrador financiero único (`BILLING_ADMIN_EMAILS`).
3. Stripe (modo real):
   - correo de soporte público → `podcastdelmigrante@gmail.com` (condición 11);
   - «Send finalized invoices and credit notes to customers» (factura de $0 del mes 13), si no está activado;
   - confirmación de cancelación (§8.3), si la opción existe;
   - comprobar el `tax_behavior` del precio LIVE (§8.6);
   - aprobación humana de devoluciones para la clave del panel, si Stripe la ofrece;
   - copiar el enlace de acceso del portal LIVE (`STRIPE_PORTAL_LOGIN_URL`, no es secreto).
4. Webhook de TEST: añadir `charge.dispute.updated` (queda en 15 eventos).
5. ~~Prueba integral del mes 13 con relojes de prueba~~ **Hecha el 06-12-2026: 27/27 correctas** (`docs/pagos-escenario-mes13-resultado-2026-12-06.md`). Revocar la clave temporal `escenario-mes13-temporal` y borrar el secreto de red en claude.ai (la Dirección lo hará). Los tres relojes «DEMTS4 renovaciones» se **conservan** como evidencia (decisión 1, 06-12-2026).
6. Autorizar, uno por uno, los pasos 1 a 10.

**Historial de Git:** se decidió no reescribirlo y fusionar con «squash» cuando se autorice. Los commits antiguos de la rama (incluido `7084bc5a`) pueden seguir accesibles en GitHub por su identificador.
