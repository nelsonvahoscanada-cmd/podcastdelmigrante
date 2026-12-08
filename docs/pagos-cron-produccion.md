# Tareas programadas de facturación en el panel de PRODUCCIÓN: estrategia (preparada, NO desplegada)

**Estado:** el código está listo y probado. En `admin-worker/wrangler.toml` el bloque `[triggers]` de producción está **comentado**. Se activa solo en el PR del panel de producción, con autorización expresa.

## 1. Qué corre y cuándo

| Cron (UTC) | Tarea | Código | Escribe en Stripe |
|---|---|---|---|
| `47 * * * *` (cada hora) | Revisión del mes 13 | `revisionFidelidad()` en `functions/_lib/fidelidad.js` | Sí: pone o retira el cupón `pdm-fidelidad-mes-13` (Subscriptions y Coupons, escritura) |
| `17 9 * * *` (diario) | Conciliación completa | `conciliar()` en `functions/_lib/pagos.js` | Sí, la misma revisión; además completa comisiones y vence enlaces |

`scheduled()` (`admin-worker/src/index.js`) distingue las tareas por `event.cron`, comparándolo con `F.CRON_FIDELIDAD`. **No hace nada** si al panel le falta `PAGOS_DB` o una clave válida para el modo configurado (`billingConfig`).

## 2. Por qué cada hora y no solo una vez al día

- El webhook del **sitio** usa una clave de solo lectura (permisos mínimos): decide el beneficio y lo deja `pendiente` en D1.
- Con la revisión horaria, el cupón llega a Stripe **como mucho ~1 h** después de la 12.ª mensualidad. La renovación siguiente llega unos 30 días después.
- Cada revisión hace además lo siguiente:
  - reevalúa los beneficios aplicados: una devolución o disputa reciente **retira** el cupón en ≤ 1 h;
  - comprueba en Stripe que el cupón siga puesto. Si alguien lo quitó, lo **repone** con una clave idempotente nueva y deja la alerta `alerta_fidelidad_cupon_ausente`;
  - si el mes gratuito ya se consumió y su aviso se perdió, **registra el comprobante** (`latest_invoice` de $0);
  - evalúa las suscripciones que renuevan en las próximas **72 h**, aunque se haya perdido un aviso;
  - escribe el **latido** `billing_settings.fidelidad_revision_at`.

## 3. Alertas y recuperación ante un posible cobro indebido en el mes gratuito

| Señal | Dónde se ve | Qué significa | Recuperación |
|---|---|---|---|
| `revision_atrasada` (más de 3 h sin latido) | Panel (sección Mes 13) y verificador (CRÍTICO) | El cron horario no corre | Revisar el Worker → Triggers. La revisión siguiente recupera todo lo pendiente |
| `alerta_fidelidad_sin_aplicar` | Auditoría (la genera el webhook del **sitio**), panel y verificador | Hay un beneficio `pendiente` desde hace más de 2 h | Igual que la anterior. También se puede lanzar «Conciliar» a mano desde el panel |
| `alerta_critica_cobro_mes_gratuito` | Auditoría, historial de la membresía, panel y verificador (CRÍTICO) | Se cobró una mensualidad que debía ser gratuita | **Automática, sin devolución:** el beneficio sigue pendiente y el mes gratuito pasa a la mensualidad siguiente (13 cobradas en 14 meses). **Alternativa humana:** devolver esa mensualidad. Requiere aprobar la política comercial; hoy el panel solo devuelve el primer pago |
| `alerta_fidelidad_cupon_ausente` | Auditoría | El cupón desapareció sin usarse | Se repone automáticamente |
| `alerta_fidelidad_revision` | Auditoría | Devolución o disputa **después** de disfrutar el mes gratuito | Revisión humana (condición comercial pendiente n.º 6) |

**Casos límite que quedan:**
- **Devolución o disputa a menos de 1 h de la renovación del mes 13, o con el borrador de la factura ya creado:** el mes puede salir gratis igualmente. Esto favorece al cliente y deja `alerta_fidelidad_revision`.
- **12.ª mensualidad recuperada tarde** (reintentos) a menos de 1 h de la renovación siguiente: ese mes se cobra. La alerta crítica y la recuperación automática lo resuelven en la mensualidad siguiente.

## 4. Activación en producción (cada paso con autorización)

1. PR del panel de producción:
   - descomentar `[triggers] crons = ["17 9 * * *", "47 * * * *"]` en `admin-worker/wrangler.toml`;
   - añadir el binding `PAGOS_DB` a la base de producción.
2. Secretos del Worker `podcastdelmigrante-admin`, con `npx wrangler secret put …`, nunca en archivos:
   - `STRIPE_SECRET_KEY`: la clave restringida LIVE **del panel** (`docs/pagos-fase-final-2026-12.md` §8.5);
   - `BILLING_ADMIN_EMAILS`.
   - Variable `PAGOS_MODO=live`, solo después del PR que habilita el modo real.
3. Comprobar en Cloudflare → Workers → `podcastdelmigrante-admin` → Settings → Triggers que aparecen los dos crons.
4. A la hora siguiente, el panel debe mostrar «Revisión horaria del mes 13 al día». Al día siguiente, la auditoría debe tener la fila `conciliacion`.
5. **Reversión:** volver a comentar `[triggers]` y desplegar, o quitar los crons en el Dashboard. Los beneficios pendientes se conservan en D1 y se aplican cuando el cron vuelva.

**Coste:** en reposo, la revisión horaria lee D1 y no llama a Stripe. Solo llama a Stripe por los beneficios pendientes o aplicados y por las renovaciones de las próximas 72 h: unas pocas peticiones por hora.
