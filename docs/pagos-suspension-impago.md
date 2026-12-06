# Suspensión automática del Perfil Premium por impago

**Fecha:** 06-12-2026. **Rama:** `claude/pagos-suspension-impago` (independiente del PR #143).
**Estado:** desarrollado y probado en local. **No** está fusionado, **no** se aplicó la migración `0009` en ninguna base y el interruptor queda **apagado** por defecto.

Autorización de la Dirección (06-12-2026, decisión 2): desarrollar en una rama independiente la suspensión automática por impago (condición comercial n.º 12).

---

## 1. Reglas

| Regla | Cómo se cumple |
|---|---|
| Suspender al vencer los **7 días de gracia** | La gracia empieza en `billing_subscriptions.first_failed_at` (primer `invoice.payment_failed`). La revisión horaria suspende cuando han pasado `dias_gracia` días (ajuste existente, 7) y la suscripción sigue `past_due` o `unpaid` |
| **Avisar antes** al empresario | `suspension_aviso_dias` días antes del fin de la gracia (2 por defecto, de 1 a 6) se envía el aviso. La suspensión nunca ocurre en la misma revisión que el aviso ni antes de **24 horas** después de él; si el aviso salió tarde, el plazo indicado en el correo es «fin de la gracia o 24 h después del aviso», lo que sea posterior |
| **Avisar después** | Correo de suspensión con el enlace del portal de Stripe para actualizar la tarjeta |
| **Reactivación automática** | Cuando la suscripción vuelve a `active` sin impago pendiente, la membresía pasa de `suspendida` a `activa` y se envía un correo, **solo si**: la suspensión la hizo este sistema en ese episodio, la membresía sigue `suspendida`, nadie la cambió a mano después, el plan sigue siendo `PREMIUM_PAID` y **no hay bloqueo** manual, editorial o de seguridad activo |
| **Protección absoluta** de fundadores, cortesías e institucionales | Tres capas: (1) el código excluye todo lo que no sea `PREMIUM_PAID` y lo que `puedeCobrar()` rechace (`billing_protected`, cortesías); (2) disparador `trg_billing_suspension_guard` impide crear el episodio; (3) disparador `trg_membership_auto_suspension_guard` impide que el actor `sistema:impago` pase una membresía protegida a `suspendida`. Una exclusión se audita como `suspension_omitida` |
| **Auditoría** de todo | `billing_audit` (actor `sistema:impago` o el administrador) y `membership_events` en cada suspensión y reactivación |
| **Sin duplicados** | Un registro por episodio en `billing_suspensions` (clave: suscripción + `first_failed_at`); actualizaciones condicionadas (`WHERE status = 'activa'` / `'suspendida'`); correos con clave idempotente de Resend `suspension-<tipo>-<suscripción>@<episodio>`; prueba de dos revisiones simultáneas |
| **Interruptor apagado** por defecto | `billing_settings.suspension_automatica = 0`. Con el interruptor apagado no se avisa ni se suspende; el seguimiento de los episodios ya abiertos (cierre y reactivación) sigue funcionando para no dejar a nadie suspendido tras pagar |
| **Migración aditiva** | `0009_suspension_impago.sql`: dos tablas nuevas, dos índices, dos disparadores y dos ajustes con `INSERT OR IGNORE`. No modifica ni borra filas ni columnas existentes |
| Solo se suspende lo que está `activa` | Una membresía en revisión, ya suspendida a mano o retirada no se toca |
| Eliminación de datos | Nunca automática. Suspender no borra ni despublica nada |

### Ciclo de un episodio

```
pago fallido (first_failed_at)
  └─ día gracia − aviso: «avisada» + correo de aviso
       ├─ paga antes del fin → «cerrada» (pago_regularizado_antes_de_suspender)
       └─ fin de la gracia (y ≥ 24 h desde el aviso) → membresía «suspendida» + correo
            ├─ paga → «reactivada» + correo (si no hay bloqueo ni cambio manual)
            ├─ bloqueo activo → espera (auditado `reactivacion_bloqueada`)
            ├─ cancelación definitiva → «cerrada» (suscripcion_cancelada): sigue suspendida;
            │    el administrador decide «Retirar → ficha gratuita»
            └─ cambio manual / retirada / cambio de plan → «cerrada»: el sistema no vuelve a tocarla
```

Un impago posterior abre un **episodio nuevo** (otro `first_failed_at`).

## 2. Componentes

| Archivo | Contenido |
|---|---|
| `db/directorio/0009_suspension_impago.sql` | Tablas `billing_suspensions` y `membership_holds`; disparadores de protección; ajustes `suspension_automatica` (0) y `suspension_aviso_dias` (2) |
| `functions/_lib/suspension.js` | `revisionGracia()`, correos ES/EN, bloqueos y resumen del panel |
| `functions/_lib/pagos.js` | Valores por defecto y límites de los dos ajustes nuevos |
| `admin-worker/src/index.js` | La revisión horaria (cron `47 * * * *`) ejecuta `revisionGracia()` después de la del mes 13 |
| `admin-worker/src/facturacion.js` y `public/` | Sección «Suspensión automática por impago»: episodios, bloqueos, formulario para bloquear o levantar un bloqueo (rol de facturación + confirmación) y los dos ajustes |
| `tests/pagos-suspension.test.mjs` | 17 pruebas |
| `admin-worker/test/facturacion.test.js` | Prueba de integración del panel (cron, ajuste, bloqueos, permisos) |

Si la base no tiene la migración `0009`, `revisionGracia()` no hace nada y el panel lo indica («migración 0009 no aplicada»). El verificador de PRUEBAS acepta las dos estructuras (17 tablas / 4 disparadores sin `0009`; 19 / 6 con ella).

### Auditoría (`billing_audit.action`)

`aviso_suspension_impago`, `suspension_automatica_impago`, `reactivacion_automatica_pago`, `reactivacion_bloqueada`, `suspension_omitida`, `suspension_error`, `correo_*_no_enviado`, `bloqueo_creado`, `bloqueo_levantado`, y los cambios de los ajustes (`ajuste`, con el valor anterior y el nuevo).

### Bloqueos

Tipos `manual`, `editorial` y `seguridad`. Impiden la **reactivación automática**; no suspenden por sí solos. Se levantan, nunca se borran (`released_at`, `released_by`). Como máximo uno activo de cada tipo por membresía.

### Correos

Remitente y servicio: los mismos de los correos del registro (Resend). Bilingües (español arriba, inglés abajo). Si Resend no está configurado o falla, la suspensión sigue su curso y se audita `correo_<tipo>_no_enviado` para que el administrador avise a mano. Stripe sigue enviando sus propios avisos de pago fallido.

## 3. Resultados de las pruebas (06-12-2026, local)

- Sitio: **689/689** (17 nuevas en `pagos-suspension`). Panel: **79/79** (1 nueva).
- Generadores de páginas (artículos, perfiles, colaboradores): `--check` correcto.
- Casos cubiertos: interruptor por defecto y límites; interruptor apagado; ciclo completo aviso → suspensión → pago → reactivación; pago durante la gracia; aviso tardío (24 h); fundador, cortesía, institucional y regalo (código **y** disparadores de D1); solo membresías `activa`; bloqueo que retiene la reactivación; cambio manual posterior; cancelación y retiro; segundo episodio; dos revisiones simultáneas sin duplicados; sin Resend; base sin `0009`; textos de los correos.

## 4. Validación en TEST (pendiente; requiere autorización expresa)

Nada de esto se ha ejecutado. Orden propuesto:

1. Aplicar `0009` **solo** en la base de PRUEBAS `b5dc23a4…`:
   `npx wrangler d1 execute <base-de-pruebas> --remote --file=db/directorio/0009_suspension_impago.sql`
2. Desplegar esta rama en el Worker `podcastdelmigrante-admin-pruebas` y en la vista previa de Pages.
3. Encender `suspension_automatica` en el panel de pruebas y bajar `dias_gracia` solo en PRUEBAS si se quiere acortar la espera (o usar un reloj de prueba).
4. Escenario con reloj de prueba de Stripe TEST y tarjeta `4000 0000 0000 0341` (falla al renovar): avanzar el reloj → aviso; avanzar hasta el fin de la gracia → suspensión y correo; cambiar a `4242` desde el portal y pagar → reactivación y correo. Repetir con un bloqueo editorial y con un perfil protegido.
5. Ejecutar el verificador (`scripts/pagos-test/verificador.mjs`) → estructura 19/6 y sin diferencias.
6. Apagar el interruptor al terminar. No hace falta ninguna clave nueva si el sitio de vista previa ya tiene la de TEST; una clave temporal con *Test clocks* solo si se usa el reloj.

## 5. Activación en producción (después del lanzamiento; cada paso con autorización)

1. Respaldo de D1 (bookmark de Time Travel) y migración `0009` (aditiva) con las comprobaciones de `docs/pagos-migracion-produccion.md`.
2. Fusión del PR de esta rama (después del PR #143).
3. Comprobar en el panel que la sección muestra «interruptor apagado» y ningún episodio.
4. Encender `suspension_automatica` cuando la Dirección lo decida. Apagarlo en cualquier momento detiene avisos y suspensiones nuevas.

## 6. Lo que esta rama NO hace

- No despublica ni modifica miniwebs: la conversión a ficha básica sigue siendo manual. Análisis aparte: `docs/miniweb-ficha-basica-analisis.md` (no implementado).
- No cancela suscripciones, no cobra, no devuelve y no habla con Stripe: solo lee D1 y escribe en las tablas de membresías y auditoría.
- No borra datos.
