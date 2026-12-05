# Migraciones 0006, 0007 y 0008 en la base de PRODUCCIÓN: procedimiento

**Estado:** preparado, **no ejecutado**. Se ejecuta solo con la autorización expresa de la dirección (bloque C de `docs/pagos-produccion.md`, sección 7).

Base de producción: `podcastdelmigrante-directorio`, id `de6b6950-eab9-4cba-827a-599b76156084`, la misma de `admin-worker/wrangler.toml`.

## Qué hacen

- Solo **añaden** objetos nuevos, todos con `IF NOT EXISTS`:
  - 9 tablas `billing_*`;
  - sus índices;
  - 3 triggers de protección.
- No modifican ni borran ninguna tabla existente: solicitudes, historial, eliminaciones, perfiles y membresías quedan intactos.
- Datos iniciales:
  - parámetros: gracia de 7 días, vigencia del enlace de 7 días, entrega en 10 días hábiles y devolución dentro de 30 días;
  - perfiles protegidos: BIZ-001 y BIZ-002 (fundadores), BIZ-003 y BIZ-004 (cortesías) y BIZ-005 (institucional).
- **La facturación de producción empieza desde cero:** no se traslada nada de TEST (ver la regla de datos en `docs/pagos-produccion.md`).

## 1. Antes (solo lectura)

Desde la carpeta del repositorio, con la sesión de Wrangler de la dirección:

```
npx wrangler d1 time-travel info podcastdelmigrante-directorio
```

Anotar el **bookmark** que devuelve: es el punto exacto al que se puede volver.

```
npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'billing_%') AS objetos_billing, (SELECT COUNT(*) FROM business_applications) AS solicitudes, (SELECT COUNT(*) FROM business_memberships) AS membresias"
```

Resultado esperado:
- `objetos_billing` = 0;
- anotar `solicitudes` y `membresias`, porque deben coincidir después.

## 2. Aplicar (en este orden)

```
npx wrangler d1 execute podcastdelmigrante-directorio --remote --file db/directorio/0006_facturacion.sql
npx wrangler d1 execute podcastdelmigrante-directorio --remote --file db/directorio/0007_suscripcion_contratada.sql
npx wrangler d1 execute podcastdelmigrante-directorio --remote --file db/directorio/0008_fidelidad_mes13.sql
```

## 3. Después (solo lectura)

```
npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "SELECT (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE 'billing_%') AS tablas, (SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_billing_%') AS triggers, (SELECT COUNT(*) FROM sqlite_master WHERE name='idx_billing_subs_one_contracted') AS indice_0007, (SELECT COUNT(*) FROM sqlite_master WHERE name='idx_billing_subs_one_live') AS indice_antiguo, (SELECT COUNT(*) FROM billing_protected) AS protegidos, (SELECT group_concat(key || '=' || value) FROM billing_settings) AS parametros, (SELECT COUNT(*) FROM billing_payment_links) + (SELECT COUNT(*) FROM billing_subscriptions) + (SELECT COUNT(*) FROM billing_invoices) + (SELECT COUNT(*) FROM billing_refunds) AS movimientos, (SELECT COUNT(*) FROM business_applications) AS solicitudes, (SELECT COUNT(*) FROM business_memberships) AS membresias"
```

Resultado esperado:

| Campo | Valor esperado |
|---|---|
| tablas | 11 (9 de 0006 + `billing_loyalty` y `billing_disputes` de 0008) |
| triggers | 4 (3 de 0006 + `trg_billing_loyalty_guard` de 0008) |
| indice_0007 | 1 |
| indice_antiguo | 0 |
| protegidos | 5 |
| parametros | `grace_days=7`, `link_ttl_days=7`, `delivery_business_days=10`, `refund_window_days=30`, `loyalty_required_payments=12` |
| movimientos | 0 (empieza desde cero) |
| solicitudes y membresias | los mismos números del paso 1 |

Cualquier diferencia detiene el proceso. Los pagos siguen cerrados mientras `PAGOS_ABIERTOS` no esté definido.

## 4. Vuelta atrás

- **Si algo falla antes de cualquier cobro:** las tablas nuevas están vacías y nada depende de ellas. Basta con borrar los objetos `billing_*`:

  ```
  npx wrangler d1 execute podcastdelmigrante-directorio --remote --command "DROP TRIGGER IF EXISTS trg_billing_loyalty_guard; DROP TABLE IF EXISTS billing_disputes; DROP TABLE IF EXISTS billing_loyalty; DROP TRIGGER IF EXISTS trg_billing_link_guard; DROP TRIGGER IF EXISTS trg_billing_customer_guard; DROP TRIGGER IF EXISTS trg_billing_subscription_guard; DROP TABLE IF EXISTS billing_audit; DROP TABLE IF EXISTS billing_events; DROP TABLE IF EXISTS billing_refunds; DROP TABLE IF EXISTS billing_invoices; DROP TABLE IF EXISTS billing_subscriptions; DROP TABLE IF EXISTS billing_customers; DROP TABLE IF EXISTS billing_payment_links; DROP TABLE IF EXISTS billing_protected; DROP TABLE IF EXISTS billing_settings;"
  ```

  Comprobar que el número de tablas `billing_%` es 0 y que solicitudes y membresías no cambiaron.
- **Último recurso:** `npx wrangler d1 time-travel restore podcastdelmigrante-directorio --bookmark <bookmark del paso 1>`. Atención: también deshace cualquier otra escritura posterior, por ejemplo solicitudes nuevas del formulario. Solo con la aprobación de la dirección.
- **Una vez que existan cobros reales:** nunca borrar registros financieros. Se cierran los pagos (`PAGOS_ABIERTOS`) y se corrige con un PR.
