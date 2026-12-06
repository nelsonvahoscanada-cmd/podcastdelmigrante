# Perfil Empresarial Premium: cierre de la fase TEST e intervenciones pendientes para el lanzamiento

**Fecha:** 06-12-2026. **Estado:** fase TEST **cerrada**. Nada se ejecutó en producción, no se fusionó ningún PR y no se usó dinero real.

---

## 1. Resumen de la fase TEST

| Área | Evidencia | Resultado |
|---|---|---|
| Pruebas automáticas | `tests/` (672) y `admin-worker/test/` (78) | 750/750 en verde; CI en verde en cada commit del PR #143 |
| Fases 3 a 6 en Stripe TEST real (28 y 29-11-2026): 3-D Secure, renovación, rechazo, gracia, recuperación, cancelación, reintentos agotados, devolución, conciliación y panel | `docs/pagos-continuidad.md` (escenario Test Clock DEMTS4, verificación final y cierres) | Correcto. Los defectos encontrados se corrigieron (`fda984f6`, `0fe70124`, `349444ec`, `54c605ff`) |
| Mes 13 con relojes de prueba en Stripe TEST real (06-12-2026), escenarios A y B | `docs/pagos-escenario-mes13-resultado-2026-12-06.md` | **27/27** correctas: 12 × $24.99, mes 13 a $0 sin cargo, mes 14 a $24.99, $299.88 en 13 meses; devolución → beneficio desplazado al mes 14. Relojes borrados |
| Ensayo sin red del escenario del mes 13 | `tests/pagos-escenario-mes13.test.mjs` | Forma parte de la CI |
| Protección de fundadores, cortesías e institucionales | `puedeCobrar()` + disparador de D1; pruebas `pagos`, `pagos-intentos`, `pagos-concurrencia`, `membresias` | Ningún cobro posible |
| Duplicados (cobros, devoluciones, cupón) | Claves idempotentes y deduplicación de eventos; pruebas `pagos-idempotencia` y `pagos-concurrencia` | Ninguno posible |
| Bloqueo de producción | `main` sin código de pagos (`/pago` y `/pagos/*` → 404); barreras de modo real en el código del PR | Activo |
| Español / inglés | e2e i18n, planes, menú y perfil Premium | Sin cambios en lo publicado |

## 2. Relojes antiguos «DEMTS4 renovaciones» (no eliminados)

Autorización de la Dirección (06-12-2026): eliminarlos **solo si** se cumplían cuatro condiciones. Resultado de la comprobación:

| Condición | Resultado |
|---|---|
| Solo TEST | **Sí.** Los tres tienen `livemode: false`; cada uno contiene un cliente ficticio «Empresa Demo 4» (`empresa-demo4@example.com`) y una suscripción ya `canceled` con `membership_id = MEM-20261128-DEMTS4` |
| No necesarios para pruebas pendientes | **Sí.** No hay ninguna prueba pendiente que los use |
| Evidencias documentadas | **Sí.** `docs/pagos-continuidad.md`, sección «Escenario Test Clock DEMTS4» y siguientes (commit `757ec736`) |
| Su eliminación no afecta conciliaciones ni otras pruebas | **No.** Borrar un reloj borra en Stripe sus clientes y suscripciones. La base D1 de PRUEBAS conserva esas suscripciones y facturas de DEMTS4, y el verificador (`scripts/pagos-test/verificador.mjs`, secciones 4 y 5) las lee una por una en Stripe: dejaría avisos «no se pudo leer en Stripe (404)» y perdería la comparación de importes que hoy da diferencia 0.00 |

**Decisión aplicada: no se eliminó nada.** La Dirección confirmó el 06-12-2026 (decisión 1) que se **conservan** como evidencia. Los relojes están detenidos, no generan cobros ni eventos y no cuestan nada. Si la Dirección prefiere borrarlos igualmente, aceptando esos avisos en el verificador de PRUEBAS, hace falta una clave TEST con *Test clocks* en escritura (la temporal o una nueva) y una autorización expresa nueva.

| Reloj | Creado | Suscripción (cancelada) | Cliente ficticio |
|---|---|---|---|
| `clock_1UguLH2YP6njtwDVtRxNPFDz` | 28-11-2026 | `sub_1UguLI2YP6njtwDVF33LUILr` | `cus_ViL1kTK9hZDX00` |
| `clock_1UguNs2YP6njtwDV0SCtJUft` | 28-11-2026 | `sub_1UguNt2YP6njtwDV8VkKtukN` | `cus_ViL4FBkARSoR9a` |
| `clock_1UhCBi2YP6njtwDVagXV0VT6` | 29-11-2026 | `sub_1UhCBj2YP6njtwDV533mBYtR` | `cus_VidSUww34vUg0z` |

**Clave temporal `escenario-mes13-temporal`:** ya no se necesita. Puede revocarse definitivamente: Stripe (Test mode) → Developers → API keys → Delete; y borrar el secreto de red de `api.stripe.com` en claude.ai → Settings.

---

## 3. Lista definitiva de intervenciones manuales pendientes para el lanzamiento

**A. Ya resuelto (no repetir):** condiciones comerciales (aprobación preliminar); recibos de pagos y devoluciones; avisos de tarjeta por vencer y de pagos fallidos; recordatorio de renovación 7 días antes; recordatorio de fin de prueba desactivado; claves LIVE del sitio y del panel guardadas; Coupons en escritura en la clave del panel; prueba integral del mes 13; decisión sobre el historial de Git (no reescribir, «squash»).

**B. Antes del lanzamiento (Dirección):**
1. Revocar la clave `escenario-mes13-temporal` y su secreto de red en claude.ai.
2. Revisión jurídica y fiscal de los borradores 08 y 09 (marcas [REVISIÓN JURÍDICA] y [REVISIÓN FISCAL]).
3. Elegir el correo del administrador financiero único y guardarlo como secreto `BILLING_ADMIN_EMAILS` en el Worker `podcastdelmigrante-admin`.
4. Stripe, modo real:
   - correo de soporte público → `podcastdelmigrante@gmail.com`;
   - «Send finalized invoices and credit notes to customers» (comprobante de $0 del mes 13), si no está activado;
   - confirmación de cancelación, si la opción existe;
   - comprobar el *Tax behavior* del precio LIVE `price_1UhgY82YP6njtwDVQ6ll5XY0`;
   - aprobación humana de devoluciones en la clave del panel, si Stripe la ofrece;
   - copiar el enlace de acceso del portal LIVE (`STRIPE_PORTAL_LOGIN_URL`).
5. Webhook de TEST: añadir `charge.dispute.updated`.
6. Borrar en claude.ai los secretos de red ya revocados (`d1-lectura-pruebas`, `automatizacion-test`), si siguen ahí.
7. ~~Decidir si se autoriza el desarrollo de la suspensión automática~~ Autorizado el 06-12-2026 en rama independiente: `claude/pagos-suspension-impago` (`docs/pagos-suspension-impago.md`). **No** bloquea el lanzamiento; al principio se opera a mano. Separación imprescindible / mejoras: `docs/pagos-lanzamiento.md` §4.

**C. Lanzamiento (cada paso con autorización expresa, en este orden; detalle en `docs/pagos-lanzamiento.md` §3):**
1. Respaldo de D1 (bookmark de Time Travel).
2. Migraciones `0006`, `0007` y `0008`.
3. Fusión «squash» del PR #143 con los pagos cerrados.
4. Variables de Pages Production (`PAGOS_DB`, `STRIPE_PRICE_ID`, `STRIPE_PORTAL_LOGIN_URL`, `PAGOS_SITE_ORIGIN`) y `BILLING_ADMIN_EMAILS` del panel.
5. PR independiente de activación del modo real (§2.4 de `docs/pagos-lanzamiento.md`) y PR del panel con `PAGOS_DB` y los crons.
6. Webhook LIVE con los 15 eventos y `STRIPE_WEBHOOK_SECRET`.
7. Pruebas de seguridad en producción.
8. `PAGOS_ABIERTOS=1`; primer pago real de $24.99 de la empresa; devolución desde el panel; conciliación.
9. PR de apertura comercial: precio «$24.99 CAD, precio final» (opción A), mes 13, `/terminos` y `/privacidad` revisados.

---

## 4. Propuesta técnica: suspensión automática del Premium tras 7 días de gracia

> **Actualización 06-12-2026:** desarrollada en la rama independiente `claude/pagos-suspension-impago` con un diseño final algo distinto (tablas de episodios y de bloqueos en lugar de columnas nuevas, aviso previo y correos). Ver `docs/pagos-suspension-impago.md`. Lo que sigue es la propuesta original.

**Condición aprobada n.º 12:** al vencer los 7 días de gracia por impago, desactivar los beneficios Premium y conservar la ficha básica, atendiendo las solicitudes de eliminación.

**Hoy:** `estadoFinanciero()` marca `gracia_vencida` con `beneficios_suspendibles: true` y el panel lo muestra; un administrador usa «Suspender» (`activa → suspendida`). Las miniwebs son páginas estáticas: suspender en D1 **no** las despublica por sí solo.

### 4.1 Diseño propuesto

1. **Migración `0009` (aditiva):** columnas `suspension_reason` (`'impago'` o `NULL`) y `suspended_at` en `business_memberships`. Así nunca se reactiva de forma automática una suspensión editorial o manual.
2. **Ajuste `billing_settings.suspension_automatica`** (`0` por defecto): la Dirección la enciende desde el panel cuando quiera.
3. **Tarea `revisionGracia()`** dentro de la revisión horaria del panel (cron `47 * * * *`), que ya existe:
   - selecciona las membresías `PREMIUM_PAID` + `activa` cuya suscripción está en `gracia_vencida`;
   - excluye siempre fundadores, cortesías e institucionales (`puedeCobrar()` + `billing_protected`);
   - pasa la membresía a `suspendida` con `suspension_reason = 'impago'`, en una sola sentencia condicionada (`WHERE status = 'activa'`), idempotente por episodio de impago (`first_failed_at`);
   - registra `membership_events` y `billing_audit` (`suspension_automatica_impago`) con actor `sistema`.
4. **Reactivación automática:** si llega `invoice.paid` que salda el impago y la membresía está `suspendida` con `suspension_reason = 'impago'`, vuelve a `activa` y se audita `reactivacion_automatica_pago`. Ocurre cuando los reintentos de Stripe (o una tarjeta nueva desde el portal) cobran después del día 7.
5. **Cancelación definitiva** (reintentos agotados → `customer.subscription.deleted`): la membresía queda `suspendida`; el panel propone «Retirar → ficha gratuita» (acción humana, sin borrar datos).
6. **Miniweb:**
   - **Fase 1 (recomendada):** alerta en el panel y correo al administrador: «Premium suspendido por impago: pasar la miniweb a ficha básica». La publicación sigue siendo manual, como hoy.
   - **Fase 2 (opcional, más adelante):** una función de Pages lee el estado de la membresía y sirve la ficha básica en lugar de la miniweb. Toca páginas publicadas y requiere un PR y una aprobación propios.
7. **Correo al cliente** (opcional, con Resend): aviso al suspender y al reactivar, con el enlace del portal. Stripe ya avisa de los pagos fallidos.
8. **Eliminación de datos:** nunca automática; las solicitudes se atienden a mano según la política de privacidad.

### 4.2 Pruebas previstas
- gracia vencida → suspendida una sola vez (dos revisiones seguidas no duplican nada);
- en gracia (día 6) → nada; ajuste apagado → nada;
- fundador, cortesía o institucional en impago → nunca se suspende;
- suspensión manual previa → nunca se reactiva sola;
- pago recuperado tras la suspensión → reactivada y auditada;
- cancelación definitiva → sigue suspendida y aparece la propuesta de retirar;
- concurrencia: webhook de pago y revisión horaria al mismo tiempo.

**Estimación:** un PR pequeño (migración aditiva, unas 150 líneas, pruebas y panel). Requiere autorización para desarrollarlo y, después, para la migración en producción.
